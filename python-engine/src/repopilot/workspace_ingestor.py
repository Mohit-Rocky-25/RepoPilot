"""Secure local folder and shallow GitHub clone ingestion."""

from __future__ import annotations

import os
import re
import subprocess
import tempfile
from pathlib import Path

from repopilot.github_client import SSRFViolationError, parse_github_repo_url
from repopilot.models import RepoIndexSummary, WorkspaceIngestResult
from repopilot.polyglot_indexer import EXTENSION_TO_LANGUAGE, IGNORED_DIRS, index_file

_SHELL_META_RE = re.compile(r"[;&|`$><\n\r]")
_BINARY_EXTS: frozenset[str] = frozenset(
    {
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".webp",
        ".ico",
        ".pdf",
        ".zip",
        ".tar",
        ".gz",
        ".exe",
        ".dll",
        ".so",
        ".dylib",
        ".bin",
    }
)
MAX_BINARY_BYTES = 1024 * 1024


def _is_safe_within_root(candidate: Path, root: Path) -> bool:
    """Guard against symlinks escaping the workspace root."""
    try:
        resolved = candidate.resolve(strict=True)
        root_resolved = root.resolve(strict=True)
        resolved.relative_to(root_resolved)
        return True
    except (OSError, ValueError):
        return False


def _index_safe_workspace(root: Path) -> tuple[RepoIndexSummary, int]:
    symbols = []
    languages: dict[str, int] = {}
    file_count = 0
    skipped_large = 0
    root_resolved = root.resolve()

    for dirpath, dirnames, filenames in os.walk(root_resolved, followlinks=False):
        dirnames[:] = sorted(
            d
            for d in dirnames
            if d not in IGNORED_DIRS and not (Path(dirpath) / d).is_symlink()
        )
        for fname in sorted(filenames):
            fpath = Path(dirpath) / fname
            if fpath.is_symlink() or not _is_safe_within_root(fpath, root_resolved):
                continue

            ext = fpath.suffix.lower()
            try:
                size = fpath.stat().st_size
            except OSError:
                continue

            if ext in _BINARY_EXTS and size > MAX_BINARY_BYTES:
                skipped_large += 1
                continue
            if size > MAX_BINARY_BYTES:
                skipped_large += 1
                continue

            lang = EXTENSION_TO_LANGUAGE.get(ext)
            if lang is None:
                continue

            rel = fpath.relative_to(root_resolved).as_posix()
            file_syms = index_file(fpath, display_path=rel)
            file_count += 1
            languages[lang] = languages.get(lang, 0) + 1
            symbols.extend(file_syms)

    summary = RepoIndexSummary(
        repo_path=str(root_resolved),
        file_count=file_count,
        symbol_count=len(symbols),
        languages=languages,
        symbols=symbols,
    )
    return summary, skipped_large


def ingest_workspace(
    source: str,
    *,
    work_dir: Path | None = None,
    timeout: float = 60.0,
) -> WorkspaceIngestResult:
    """Ingest a local directory or shallow-clone a public https://github.com/owner/repo URL."""
    cleaned = source.strip()
    if not cleaned:
        raise ValueError("Workspace source path or GitHub URL cannot be empty.")
    if _SHELL_META_RE.search(cleaned):
        raise SSRFViolationError("Rejected unsafe characters in workspace source.")

    candidate_path = Path(cleaned)
    if candidate_path.is_dir():
        resolved = candidate_path.resolve()
        summary, skipped = _index_safe_workspace(resolved)
        return WorkspaceIngestResult(
            source=cleaned,
            workspace_path=str(resolved),
            is_cloned=False,
            summary=summary,
            skipped_large_binaries=skipped,
        )

    owner, repo = parse_github_repo_url(cleaned)
    safe_url = f"https://github.com/{owner}/{repo}.git"

    parent_dir = (
        work_dir.resolve()
        if work_dir is not None
        else Path(tempfile.mkdtemp(prefix="repopilot_clone_"))
    )
    dest = parent_dir / f"{owner}_{repo}"
    if dest.exists():
        summary, skipped = _index_safe_workspace(dest)
        return WorkspaceIngestResult(
            source=cleaned,
            workspace_path=str(dest),
            is_cloned=True,
            summary=summary,
            skipped_large_binaries=skipped,
        )

    subprocess.run(
        ["git", "clone", "--depth", "1", "--single-branch", safe_url, str(dest)],
        check=True,
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    summary, skipped = _index_safe_workspace(dest)
    return WorkspaceIngestResult(
        source=cleaned,
        workspace_path=str(dest),
        is_cloned=True,
        summary=summary,
        skipped_large_binaries=skipped,
    )
