"""Async GitHub client with strict SSRF host validation and immutable SHA resolution."""

from __future__ import annotations

import base64
import ipaddress
import os
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote, urlparse

import httpx

ALLOWED_GITHUB_HOSTS: frozenset[str] = frozenset({"github.com", "api.github.com"})
GITHUB_API_BASE = "https://api.github.com"


class SSRFViolationError(ValueError):
    """Raised when a URL fails strict GitHub SSRF allowlist validation."""


class GitHubAPIError(RuntimeError):
    """Raised when the GitHub REST API returns an HTTP error (401/403/404/429/etc.)."""

    def __init__(
        self,
        status_code: int,
        message: str,
        *,
        reset_at: str | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.reset_at = reset_at


@dataclass(frozen=True)
class GitHubTreeEntry:
    """Single entry returned by GitHub's recursive git tree API."""

    path: str
    mode: str
    entry_type: str
    sha: str
    size: int = 0


@dataclass(frozen=True)
class GitHubTreeResult:
    """Resolved repository metadata, pinned SHA, and recursive file tree."""

    owner: str
    repo: str
    default_branch: str
    commit_sha: str
    tree_sha: str
    truncated: bool
    entries: list[GitHubTreeEntry]


def validate_github_url(url: str) -> str:
    """Validate that a URL uses HTTPS and points strictly to github.com or api.github.com."""
    cleaned = url.strip()
    if not cleaned:
        raise SSRFViolationError("Empty URL is not allowed.")

    parsed = urlparse(cleaned)
    if parsed.scheme != "https":
        raise SSRFViolationError(
            f"SSRF Violation: Scheme '{parsed.scheme}' is forbidden. Only 'https' is permitted."
        )

    hostname = (parsed.hostname or "").lower()
    if not hostname:
        raise SSRFViolationError("SSRF Violation: URL is missing a valid hostname.")

    # Reject raw IP literals and localhost explicitly
    if hostname == "localhost":
        raise SSRFViolationError("SSRF Violation: 'localhost' is forbidden.")
    try:
        ipaddress.ip_address(hostname)
        raise SSRFViolationError(f"SSRF Violation: IP literal '{hostname}' is forbidden.")
    except ValueError:
        pass

    if hostname not in ALLOWED_GITHUB_HOSTS:
        raise SSRFViolationError(
            f"SSRF Violation: Host '{hostname}' is not in {sorted(ALLOWED_GITHUB_HOSTS)}."
        )

    return cleaned


def parse_github_repo_url(url: str) -> tuple[str, str]:
    """Extract (owner, repo) from a validated https://github.com/owner/repo URL."""
    cleaned = validate_github_url(url)
    parsed = urlparse(cleaned)
    if (parsed.hostname or "").lower() != "github.com":
        raise SSRFViolationError("Repository URL must use host 'github.com'.")

    parts = [p for p in parsed.path.split("/") if p]
    if len(parts) < 2:
        raise ValueError(f"Invalid GitHub repository URL: '{url}'. Expected /owner/repo.")

    owner, repo = parts[0], parts[1].removesuffix(".git")
    if owner in {".", ".."} or repo in {".", ".."} or ".." in owner or ".." in repo:
        raise SSRFViolationError("Invalid owner or repository name.")
    return owner, repo


class GitHubClient:
    """Async GitHub REST API client with SSRF allowlist and lazy blob fetching."""

    def __init__(
        self,
        token: str | None = None,
        timeout: float = 20.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        raw_token = token if token is not None else os.environ.get("GITHUB_TOKEN")
        self._token = raw_token.strip() if raw_token and raw_token.strip() else None
        self._timeout = timeout
        self._transport = transport

    def _build_headers(self) -> dict[str, str]:
        headers: dict[str, str] = {
            "Accept": "application/vnd.github+json",
            "User-Agent": "RepoPilot-Python-Engine/0.1",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        return headers

    def _translate_http_error(self, resp: httpx.Response, url: str) -> GitHubAPIError:
        reset_hdr = resp.headers.get("x-ratelimit-reset")
        reset_at: str | None = None
        if reset_hdr and reset_hdr.isdigit():
            reset_at = datetime.fromtimestamp(int(reset_hdr), tz=UTC).isoformat()

        if resp.status_code == 401:
            return GitHubAPIError(
                401,
                "GitHub authentication failed (HTTP 401). Check your GitHub token.",
            )
        if resp.status_code in {403, 429}:
            remaining = resp.headers.get("x-ratelimit-remaining")
            if resp.status_code == 429 or remaining == "0" or "rate limit" in resp.text.lower():
                return GitHubAPIError(
                    429,
                    f"GitHub API rate limit exceeded (HTTP {resp.status_code}). "
                    "Provide a GitHub token to raise quota.",
                    reset_at=reset_at,
                )
            return GitHubAPIError(
                403,
                "GitHub access forbidden (HTTP 403). Check repository visibility or token scopes.",
                reset_at=reset_at,
            )
        return GitHubAPIError(
            resp.status_code,
            f"GitHub API request failed (HTTP {resp.status_code}) for {url}",
        )

    async def _get_json(self, url: str) -> dict[str, Any]:
        validated_url = validate_github_url(url)
        async with httpx.AsyncClient(
            timeout=self._timeout,
            follow_redirects=False,
            transport=self._transport,
        ) as client:
            resp = await client.get(validated_url, headers=self._build_headers())
            if resp.status_code >= 400:
                raise self._translate_http_error(resp, validated_url)
            data = resp.json()
            if not isinstance(data, dict):
                raise ValueError(f"Expected JSON object from {validated_url}")
            return data

    async def _get_raw_blob_by_sha(self, owner: str, repo: str, blob_sha: str) -> str:
        safe_owner = quote(owner, safe="")
        safe_repo = quote(repo, safe="")
        safe_sha = quote(blob_sha, safe="")
        url = validate_github_url(
            f"{GITHUB_API_BASE}/repos/{safe_owner}/{safe_repo}/git/blobs/{safe_sha}"
        )
        headers = self._build_headers()
        headers["Accept"] = "application/vnd.github.raw+json"
        async with httpx.AsyncClient(
            timeout=self._timeout,
            follow_redirects=False,
            transport=self._transport,
        ) as client:
            resp = await client.get(url, headers=headers)
            if resp.status_code >= 400:
                raise self._translate_http_error(resp, url)
            return resp.content.decode("utf-8", errors="replace")

    async def resolve_default_head(self, owner: str, repo: str) -> tuple[str, str, str]:
        """Return (default_branch, commit_sha, tree_sha) for the repository HEAD."""
        repo_meta = await self._get_json(f"{GITHUB_API_BASE}/repos/{owner}/{repo}")
        default_branch = str(repo_meta.get("default_branch") or "main")
        commit_data = await self._get_json(
            f"{GITHUB_API_BASE}/repos/{owner}/{repo}/commits/{default_branch}"
        )
        commit_sha = str(commit_data["sha"])
        commit_obj = commit_data.get("commit", {})
        tree_obj = commit_obj.get("tree", {}) if isinstance(commit_obj, dict) else {}
        tree_sha = str(tree_obj.get("sha") or commit_sha)
        return default_branch, commit_sha, tree_sha

    async def fetch_recursive_tree(self, repo_url: str) -> GitHubTreeResult:
        """Resolve default branch HEAD to an immutable SHA and fetch the recursive tree."""
        owner, repo = parse_github_repo_url(repo_url)
        default_branch, commit_sha, tree_sha = await self.resolve_default_head(owner, repo)
        tree_resp = await self._get_json(
            f"{GITHUB_API_BASE}/repos/{owner}/{repo}/git/trees/{tree_sha}?recursive=1"
        )
        raw_entries = tree_resp.get("tree", [])
        entries: list[GitHubTreeEntry] = []
        if isinstance(raw_entries, list):
            for item in raw_entries:
                if not isinstance(item, dict) or "path" not in item:
                    continue
                entries.append(
                    GitHubTreeEntry(
                        path=str(item["path"]),
                        mode=str(item.get("mode", "")),
                        entry_type=str(item.get("type", "blob")),
                        sha=str(item.get("sha", "")),
                        size=int(item.get("size", 0) or 0),
                    )
                )
        return GitHubTreeResult(
            owner=owner,
            repo=repo,
            default_branch=default_branch,
            commit_sha=commit_sha,
            tree_sha=tree_sha,
            truncated=bool(tree_resp.get("truncated", False)),
            entries=entries,
        )

    async def fetch_raw_blob(self, owner: str, repo: str, commit_sha: str, file_path: str) -> str:
        """Lazily fetch a single file's UTF-8 contents at a pinned commit SHA."""
        clean_path = file_path.lstrip("/")
        if ".." in clean_path.split("/"):
            raise SSRFViolationError("Path traversal detected in file_path.")
        safe_owner = quote(owner, safe="")
        safe_repo = quote(repo, safe="")
        safe_sha = quote(commit_sha, safe="")
        encoded_path = "/".join(quote(segment, safe="") for segment in clean_path.split("/"))
        data = await self._get_json(
            f"{GITHUB_API_BASE}/repos/{safe_owner}/{safe_repo}/contents/{encoded_path}?ref={safe_sha}"
        )
        encoding = data.get("encoding")
        content = data.get("content", "")
        if encoding == "base64" and isinstance(content, str):
            raw_bytes = base64.b64decode(content)
            return raw_bytes.decode("utf-8", errors="replace")
        if encoding == "none" and isinstance(data.get("sha"), str) and data["sha"]:
            return await self._get_raw_blob_by_sha(owner, repo, data["sha"])
        if isinstance(content, str) and content != "":
            return content
        if encoding == "none":
            raise ValueError(f"Blob '{file_path}' exceeded 1 MB and returned no sha for fallback.")
        return ""
