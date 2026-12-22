"""Open-Source & GSoC Issue Triage, Auto-Traceback Mapping, and PR Review Intelligence."""

from __future__ import annotations

import hashlib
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
_V8_TRACE_LINE_RE = re.compile(r"\bat\s+(?:async\s+)?(?:[^\s(]+\s+\()?[^:()\s]+:\d+(?::\d+)?\)?")
_GO_FRAME_LINE_RE = re.compile(r"\.go:\d+(?:\s+\+0x[0-9a-fA-F]+)?")
_RUST_FRAME_LINE_RE = re.compile(r"\.rs:\d+(?::\d+)?")
_JVM_FRAME_LINE_RE = re.compile(
    r"^\s*at\s+[a-zA-Z0-9_$.]+\([a-zA-Z0-9_\-./\\]+\.(?:java|kt):\d+\)\s*$"
)
_DOTNET_FRAME_LINE_RE = re.compile(
    r"^\s*at\s+[a-zA-Z0-9_$.<>]+\(?\)?\s+in\s+.+\.cs:line\s+\d+\s*$"
)
_TS_ERROR_LINE_RE = re.compile(
    r"^[a-zA-Z0-9_./\\-]+\.tsx?\(\d+,\d+\):\s*error\s+TS\d+:", re.IGNORECASE
)
_ERROR_HEADER_RE = re.compile(
    r'^(?:Uncaught\s+)?(?:Exception in thread "[^"]*"\s+)?'
    r"(?:[A-Za-z_][A-Za-z0-9_.]*(?:Error|Exception)|AggregateError):"
)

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


def _resolve_token_scope(token: str | None) -> tuple[str | None, str]:
    raw_token = token if token is not None else os.environ.get("GITHUB_TOKEN")
    clean_token = raw_token.strip() if raw_token and raw_token.strip() else None
    if not clean_token:
        return None, "anon"
    digest = hashlib.sha256(clean_token.encode("utf-8")).hexdigest()[:16]
    return clean_token, f"tok:{digest}"


def _build_headers(token: str | None = None, etag: str | None = None) -> dict[str, str]:
    clean_token, _scope = _resolve_token_scope(token)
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
    """Extract Python, V8/TS, Go, Rust, Java/Kotlin, and C# stack trace blocks from markdown."""
    if not body or not body.strip():
        return None

    lines = body.splitlines()
    extracted: list[str] = []
    in_py_trace = False
    in_go_panic = False

    for line in lines:
        stripped = line.strip()
        if stripped.startswith("```"):
            if (in_py_trace or in_go_panic) and extracted:
                break
            continue

        if (
            "Traceback (most recent call last):" in line
            or "During handling of the above exception" in line
            or "The above exception was the direct cause" in line
        ):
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

        # Go panic header and stack lines
        if stripped.startswith("panic:") or stripped.startswith("goroutine "):
            in_go_panic = True
            extracted.append(line)
            continue
        if in_go_panic:
            if _GO_FRAME_LINE_RE.search(line) or stripped.endswith(")"):
                extracted.append(line)
                continue
            if not stripped:
                in_go_panic = False

        # Rust panic lines
        if stripped.startswith("thread '") and "panicked at" in stripped:
            extracted.append(line)
            continue
        if _RUST_FRAME_LINE_RE.search(line) and (
            stripped.startswith("at ") or re.match(r"^\d+:", stripped)
        ):
            extracted.append(line)
            continue

        # Java/Kotlin and C#/.NET frames
        if _JVM_FRAME_LINE_RE.match(line) or _DOTNET_FRAME_LINE_RE.match(line):
            extracted.append(line)
            continue

        # Multi-language exception header + JS/TS V8 frames + TypeScript compiler errors
        if (
            _ERROR_HEADER_RE.match(stripped)
            or _V8_TRACE_LINE_RE.search(line)
            or _TS_ERROR_LINE_RE.match(stripped)
        ):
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
    force_refresh: bool = False,
    transport: httpx.AsyncBaseTransport | None = None,
    timeout: float = 15.0,
) -> list[IssueTriageItem]:
    """Fetch and classify up to 30 open non-PR issues with token-scoped ETag/TTL caching."""
    owner, repo = parse_owner_repo(repo_url)
    clean_token, token_scope = _resolve_token_scope(github_token)
    cache_key = f"{owner.lower()}/{repo.lower()}::{token_scope}"
    now = time.monotonic()

    cached = None if force_refresh else _TRIAGE_CACHE.get(cache_key)
    cached_etag: str | None = None
    if cached is not None:
        ts, cached_etag, cached_items = cached
        if (now - ts) < _CACHE_TTL_SECONDS:
            return cached_items

    issues: list[IssueTriageItem] = []
    new_etag: str | None = None
    target_count = 30
    max_pages = 3
    per_page = 50

    async with httpx.AsyncClient(
        timeout=timeout,
        follow_redirects=False,
        transport=transport,
    ) as client:
        for page in range(1, max_pages + 1):
            url = validate_github_url(
                f"{GITHUB_API_BASE}/repos/{owner}/{repo}/issues"
                f"?state=open&per_page={per_page}&page={page}&sort=updated"
            )
            page_etag = cached_etag if page == 1 else None
            resp = await client.get(url, headers=_build_headers(clean_token, etag=page_etag))
            if page == 1 and resp.status_code == 304 and cached is not None:
                _TRIAGE_CACHE[cache_key] = (now, cached_etag, cached[2])
                return cached[2]

            _check_rate_limit_response(resp)
            resp.raise_for_status()
            if page == 1:
                new_etag = resp.headers.get("etag")
            raw_items = resp.json()
            if not isinstance(raw_items, list) or not raw_items:
                break

            for item in raw_items:
                if not isinstance(item, dict) or "pull_request" in item:
                    continue
                issues.append(_build_issue_item(item))
                if len(issues) >= target_count:
                    break

            if len(issues) >= target_count or len(raw_items) < per_page:
                break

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
        lines.append("- No stack trace frames were mapped to local repository symbols.")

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

        # Fetch linked PRs lazily and filter strictly to PRs referencing #<issue_number>
        linked_prs: list[LinkedPRSummary] = []
        issue_ref_re = re.compile(rf"(?:^|[^\w])#{issue_number}\b")
        pr_resp = await client.get(search_url, headers=_build_headers(github_token))
        if pr_resp.status_code == 200:
            pr_data = pr_resp.json()
            pr_items = pr_data.get("items", []) if isinstance(pr_data, dict) else []
            for pr_raw in pr_items[:10]:
                if not isinstance(pr_raw, dict) or "number" not in pr_raw:
                    continue
                pr_title = str(pr_raw.get("title", ""))
                pr_body = str(pr_raw.get("body") or "")
                # Ignore false-positive numeric matches (e.g. #12 matching #120 or years).
                if (pr_body or "#" in pr_title) and not (
                    issue_ref_re.search(pr_title) or issue_ref_re.search(pr_body)
                ):
                    continue
                if len(linked_prs) >= 5:
                    break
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
                if len(linked_prs) < 2:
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
                        title=pr_title,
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
