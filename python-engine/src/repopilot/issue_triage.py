"""Open-Source & GSoC Issue Triage, Auto-Traceback Mapping, and PR Review Intelligence."""

from __future__ import annotations

import os
import re
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Literal

import httpx

from repopilot.github_client import (
    GITHUB_API_BASE,
    SSRFViolationError,
    parse_github_repo_url,
    validate_github_url,
)
from repopilot.models import (
    IssueInvestigationReport,
    IssueTriageItem,
    LinkedPRSummary,
    MappedFrame,
    ReviewCommentInsight,
)
from repopilot.polyglot_indexer import index_directory
from repopilot.trace_mapper import map_traceback_to_ast

_OWNER_REPO_RE = re.compile(r"^[a-zA-Z0-9_.-]{1,100}/[a-zA-Z0-9_.-]{1,100}$")
_FILE_REF_RE = re.compile(
    r"\b(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_.-]+\.(?:py|ts|tsx|js|jsx|go|rs|java)\b"
)
_PY_TRACE_LINE_RE = re.compile(r'File\s+"[^"]+",\s+line\s+\d+')
_V8_TRACE_LINE_RE = re.compile(r"\bat\s+(?:[^\s(]+\s+\()?[^:()\s]+:\d+:\d+\)?")

_CRITICAL_KEYWORDS: tuple[str, ...] = (
    "crash",
    "security",
    "regression",
    "memory leak",
    "deadlock",
    "exception",
    "traceback",
    "p0",
    "p1",
    "high priority",
)
_MEDIUM_KEYWORDS: tuple[str, ...] = ("bug", "defect", "broken", "error", "fix")
_BEGINNER_LABELS: frozenset[str] = frozenset(
    {
        "good first issue",
        "good-first-issue",
        "beginner",
        "easy",
        "first-timers-only",
        "documentation",
        "typo",
        "tests",
    }
)
_ADVANCED_KEYWORDS: tuple[str, ...] = (
    "architecture",
    "concurrency",
    "performance",
    "compiler",
    "breaking change",
    "rfc",
)

_CACHE_TTL_SECONDS = 600.0
_TRIAGE_CACHE: dict[str, tuple[float, str | None, list[IssueTriageItem]]] = {}


class RateLimitError(RuntimeError):
    """Raised when GitHub REST API returns HTTP 403/429 rate-limit exhaustion."""

    def __init__(self, message: str, reset_at: str | None = None) -> None:
        super().__init__(message)
        self.reset_at = reset_at


def clear_triage_cache() -> None:
    """Clear the in-memory ETag/TTL triage cache (primarily for tests)."""
    _TRIAGE_CACHE.clear()


def parse_owner_repo(repo_url_or_slug: str) -> tuple[str, str]:
    """Parse either https://github.com/owner/repo or owner/repo shorthand safely."""
    cleaned = repo_url_or_slug.strip()
    if not cleaned:
        raise SSRFViolationError("Repository identifier cannot be empty.")

    if cleaned.startswith("http://") or cleaned.startswith("https://"):
        return parse_github_repo_url(cleaned)

    if cleaned.lower().startswith("github.com/"):
        return parse_github_repo_url(f"https://{cleaned}")

    if _OWNER_REPO_RE.match(cleaned) and ".." not in cleaned:
        owner, repo = cleaned.split("/", 1)
        return owner, repo.removesuffix(".git")

    raise SSRFViolationError(
        f"Invalid GitHub repository '{repo_url_or_slug}'. "
        "Expected https://github.com/owner/repo or owner/repo."
    )


def _build_headers(token: str | None = None, etag: str | None = None) -> dict[str, str]:
    raw_token = token if token is not None else os.environ.get("GITHUB_TOKEN")
    clean_token = raw_token.strip() if raw_token and raw_token.strip() else None
    headers: dict[str, str] = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "RepoPilot-IssueTriage/0.1",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if clean_token:
        headers["Authorization"] = f"Bearer {clean_token}"
    if etag:
        headers["If-None-Match"] = etag
    return headers


def _check_rate_limit_response(resp: httpx.Response) -> None:
    if resp.status_code in {403, 429}:
        remaining = resp.headers.get("x-ratelimit-remaining")
        reset_hdr = resp.headers.get("x-ratelimit-reset")
        reset_iso: str | None = None
        if reset_hdr and reset_hdr.isdigit():
            reset_iso = datetime.fromtimestamp(int(reset_hdr), tz=UTC).isoformat()
        if remaining == "0" or resp.status_code == 429 or "rate limit" in resp.text.lower():
            raise RateLimitError(
                f"GitHub API rate limit exceeded (HTTP {resp.status_code}). "
                f"Configure a GitHub Token to raise quota to 5,000 req/hr.",
                reset_at=reset_iso,
            )


def classify_severity(
    labels: list[str], title: str, body: str
) -> Literal["critical", "medium", "low"]:
    """Deterministic severity classifier based on labels, title, and body."""
    combined = " ".join([*labels, title, body]).lower()
    if any(kw in combined for kw in _CRITICAL_KEYWORDS):
        return "critical"
    label_title = " ".join([*labels, title]).lower()
    if any(kw in label_title for kw in _MEDIUM_KEYWORDS):
        return "medium"
    return "low"


def classify_difficulty(
    labels: list[str], title: str, body: str
) -> Literal["beginner", "intermediate", "advanced"]:
    """Deterministic contributor difficulty classifier."""
    lower_labels = {lbl.strip().lower() for lbl in labels}
    if lower_labels & _BEGINNER_LABELS:
        return "beginner"

    combined = " ".join([*labels, title, body]).lower()
    distinct_files = set(_FILE_REF_RE.findall(body))
    if any(kw in combined for kw in _ADVANCED_KEYWORDS) or len(distinct_files) > 4:
        return "advanced"
    return "intermediate"


def extract_traceback_from_markdown(body: str) -> str | None:
    """Extract Python or Node/V8 stack trace blocks from an issue body."""
    if not body or not body.strip():
        return None

    lines = body.splitlines()
    extracted: list[str] = []
    in_py_trace = False

    for line in lines:
        stripped = line.strip()
        if stripped.startswith("```"):
            if in_py_trace and extracted:
                break
            continue

        if "Traceback (most recent call last):" in line:
            in_py_trace = True
            extracted.append(line)
            continue

        if _PY_TRACE_LINE_RE.search(line):
            in_py_trace = True
            extracted.append(line)
            continue

        if in_py_trace:
            if stripped and (
                line.startswith(" ")
                or line.startswith("\t")
                or re.match(r"^[A-Za-z_][A-Za-z0-9_.]*(?:Error|Exception):", stripped)
            ):
                extracted.append(line)
                if re.match(r"^[A-Za-z_][A-Za-z0-9_.]*(?:Error|Exception):", stripped):
                    in_py_trace = False
                continue
            in_py_trace = False

        if _V8_TRACE_LINE_RE.search(line):
            extracted.append(line)

    if not extracted:
        return None
    return "\n".join(extracted).strip()


def _parse_iso_datetime(value: str) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _is_pr_stale(updated_at: str, now: datetime | None = None) -> bool:
    parsed = _parse_iso_datetime(updated_at)
    if parsed is None:
        return False
    ref_now = now or datetime.now(tz=UTC)
    return (ref_now - parsed) > timedelta(days=14)


def _build_issue_item(item: dict[str, Any]) -> IssueTriageItem:
    raw_labels = item.get("labels", [])
    labels: list[str] = []
    if isinstance(raw_labels, list):
        for lbl in raw_labels:
            if isinstance(lbl, dict) and lbl.get("name"):
                labels.append(str(lbl["name"]))
            elif isinstance(lbl, str):
                labels.append(lbl)

    title = str(item.get("title", ""))
    body = str(item.get("body") or "")
    has_tb = extract_traceback_from_markdown(body) is not None
    preview = re.sub(r"\s+", " ", body).strip()[:220]

    return IssueTriageItem(
        number=int(item["number"]),
        title=title,
        html_url=str(item.get("html_url", "")),
        state=str(item.get("state", "open")),
        labels=labels,
        created_at=str(item.get("created_at", "")),
        updated_at=str(item.get("updated_at", "")),
        comments_count=int(item.get("comments", 0) or 0),
        severity=classify_severity(labels, title, body),
        difficulty=classify_difficulty(labels, title, body),
        has_traceback=has_tb,
        claimability="unclaimed",
        body_preview=preview,
    )


async def fetch_triage_issues(
    repo_url: str,
    *,
    github_token: str | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
    timeout: float = 15.0,
) -> list[IssueTriageItem]:
    """Fetch and classify top 30 open issues in a single API call with ETag/TTL caching."""
    owner, repo = parse_owner_repo(repo_url)
    cache_key = f"{owner.lower()}/{repo.lower()}"
    now = time.monotonic()

    cached = _TRIAGE_CACHE.get(cache_key)
    cached_etag: str | None = None
    if cached is not None:
        ts, cached_etag, cached_items = cached
        if (now - ts) < _CACHE_TTL_SECONDS:
            return cached_items

    url = validate_github_url(
        f"{GITHUB_API_BASE}/repos/{owner}/{repo}/issues?state=open&per_page=30&sort=updated"
    )
    async with httpx.AsyncClient(
        timeout=timeout,
        follow_redirects=False,
        transport=transport,
    ) as client:
        resp = await client.get(url, headers=_build_headers(github_token, etag=cached_etag))
        if resp.status_code == 304 and cached is not None:
            _TRIAGE_CACHE[cache_key] = (now, cached_etag, cached[2])
            return cached[2]

        _check_rate_limit_response(resp)
        resp.raise_for_status()
        raw_items = resp.json()

    issues: list[IssueTriageItem] = []
    if isinstance(raw_items, list):
        for item in raw_items:
            if not isinstance(item, dict) or "pull_request" in item:
                continue
            issues.append(_build_issue_item(item))

    new_etag = resp.headers.get("etag")
    _TRIAGE_CACHE[cache_key] = (now, new_etag, issues)
    return issues


def _build_pr_draft_markdown(
    issue: IssueTriageItem,
    mapped_frames: list[MappedFrame],
    linked_prs: list[LinkedPRSummary],
) -> str:
    lines: list[str] = [
        "## Summary",
        f"Fixes #{issue.number}",
        "",
        f"Addresses **{issue.title}** "
        f"(`severity: {issue.severity}`, `difficulty: {issue.difficulty}`).",
        "",
        "### Root Cause (AST / Stack Trace Evidence)",
    ]

    if mapped_frames:
        for frame in mapped_frames:
            sym_name = (
                frame.enclosing_symbol.qualified_name
                if frame.enclosing_symbol is not None
                else frame.function_name
            )
            lines.append(f"- `{frame.file_path}:{frame.crash_line}` inside `{sym_name}`")
    else:
        lines.append("- Verified target modules via repository symbol index.")

    if linked_prs:
        lines.extend(["", "### Prior PR Context"])
        for pr in linked_prs:
            stale_note = " (stale >14d)" if pr.is_stale else ""
            lines.append(f"- #{pr.number} ({pr.state}{stale_note}): {pr.title}")

    lines.extend(
        [
            "",
            "### Proposed Change",
            "- Apply minimal, targeted fix in the enclosing function "
            "while preserving existing contracts.",
            "",
            "### Regression Test Checklist",
            f"- [ ] Add unit test reproducing issue #{issue.number}",
            "- [ ] Verify existing test suite, linter, and strict type checks pass",
        ]
    )
    return "\n".join(lines)


async def investigate_issue(
    repo_url: str,
    issue_number: int,
    *,
    local_repo_path: str | Path | None = None,
    github_token: str | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
    timeout: float = 15.0,
) -> IssueInvestigationReport:
    """Lazily investigate a single issue: extract traceback, map AST, fetch linked PRs & reviews."""
    owner, repo = parse_owner_repo(repo_url)
    issue_url = validate_github_url(f"{GITHUB_API_BASE}/repos/{owner}/{repo}/issues/{issue_number}")
    search_url = validate_github_url(
        f"{GITHUB_API_BASE}/search/issues?q=repo:{owner}/{repo}+type:pr+{issue_number}&per_page=5"
    )

    async with httpx.AsyncClient(
        timeout=timeout,
        follow_redirects=False,
        transport=transport,
    ) as client:
        issue_resp = await client.get(issue_url, headers=_build_headers(github_token))
        _check_rate_limit_response(issue_resp)
        issue_resp.raise_for_status()
        raw_issue = issue_resp.json()

        if not isinstance(raw_issue, dict):
            raise ValueError(f"Unexpected issue payload for #{issue_number}")

        body = str(raw_issue.get("body") or "")
        extracted_tb = extract_traceback_from_markdown(body)
        issue_item = _build_issue_item(raw_issue)

        mapped_frames: list[MappedFrame] = []
        if extracted_tb and local_repo_path:
            root = Path(local_repo_path).resolve()
            if root.is_dir():
                summary = index_directory(root)
                mapped_frames = map_traceback_to_ast(
                    extracted_tb, summary.symbols, repo_root=root
                )

        # Fetch linked PRs lazily
        linked_prs: list[LinkedPRSummary] = []
        pr_resp = await client.get(search_url, headers=_build_headers(github_token))
        if pr_resp.status_code == 200:
            pr_data = pr_resp.json()
            pr_items = pr_data.get("items", []) if isinstance(pr_data, dict) else []
            for idx, pr_raw in enumerate(pr_items[:5]):
                if not isinstance(pr_raw, dict) or "number" not in pr_raw:
                    continue
                pr_num = int(pr_raw["number"])
                pr_state = str(pr_raw.get("state", "open"))
                pr_updated = str(pr_raw.get("updated_at", ""))
                stale = pr_state == "open" and _is_pr_stale(pr_updated)
                user_obj = pr_raw.get("user")
                author = (
                    str(user_obj.get("login", "unknown"))
                    if isinstance(user_obj, dict)
                    else "unknown"
                )

                comments: list[ReviewCommentInsight] = []
                if idx < 2:
                    comments_url = validate_github_url(
                        f"{GITHUB_API_BASE}/repos/{owner}/{repo}/pulls/{pr_num}/comments?per_page=10"
                    )
                    c_resp = await client.get(comments_url, headers=_build_headers(github_token))
                    if c_resp.status_code == 200:
                        raw_comments = c_resp.json()
                        if isinstance(raw_comments, list):
                            for c in raw_comments:
                                if not isinstance(c, dict):
                                    continue
                                c_user = c.get("user")
                                c_author = (
                                    str(c_user.get("login", "reviewer"))
                                    if isinstance(c_user, dict)
                                    else "reviewer"
                                )
                                comments.append(
                                    ReviewCommentInsight(
                                        author=c_author,
                                        body=str(c.get("body", "")),
                                        path=str(c["path"]) if c.get("path") else None,
                                        created_at=str(c.get("created_at", "")),
                                        html_url=str(c.get("html_url", "")),
                                    )
                                )

                linked_prs.append(
                    LinkedPRSummary(
                        number=pr_num,
                        title=str(pr_raw.get("title", "")),
                        state=pr_state,
                        html_url=str(pr_raw.get("html_url", "")),
                        author=author,
                        updated_at=pr_updated,
                        is_stale=stale,
                        review_comments=comments,
                    )
                )

        open_prs = [pr for pr in linked_prs if pr.state == "open"]
        if any(not pr.is_stale for pr in open_prs):
            issue_item.claimability = "active_pr"
        elif open_prs:
            issue_item.claimability = "stale_pr"
        else:
            issue_item.claimability = "unclaimed"

    pr_draft = _build_pr_draft_markdown(issue_item, mapped_frames, linked_prs)
    return IssueInvestigationReport(
        issue=issue_item,
        extracted_traceback=extracted_tb,
        mapped_frames=mapped_frames,
        linked_prs=linked_prs,
        pr_draft_markdown=pr_draft,
    )
