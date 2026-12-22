"""FastAPI service exposing RepoPilot's AST, FTS5, trace mapping, and LibCST engine."""

from __future__ import annotations

import os
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from repopilot.cst_patcher import patch_function_source
from repopilot.github_client import GitHubAPIError, SSRFViolationError
from repopilot.issue_triage import RateLimitError, fetch_triage_issues, investigate_issue
from repopilot.models import (
    HybridSearchResponse,
    IssueInvestigationReport,
    IssueTriageItem,
    MappedFrame,
    PatchResult,
    PatchVerificationResult,
    RepoIndexSummary,
    SearchHit,
    WorkspaceIngestResult,
)
from repopilot.patch_verifier import verify_patch
from repopilot.polyglot_indexer import index_directory
from repopilot.search_engine import RepoSearchEngine
from repopilot.trace_mapper import map_traceback_to_symbols
from repopilot.workspace_ingestor import ingest_workspace

app = FastAPI(
    title="RepoPilot Python Engine",
    version="0.1.0",
    description="Deterministic Python AST, Tree-sitter, SQLite FTS5, and LibCST engine.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_allowed_roots() -> list[Path]:
    """Return resolved allowed workspace roots (REPOPILOT_ALLOWED_ROOTS or current cwd)."""
    configured = os.environ.get("REPOPILOT_ALLOWED_ROOTS", "").strip()
    if configured:
        roots = [Path(p.strip()).resolve() for p in configured.split(os.pathsep) if p.strip()]
        if roots:
            return roots
    return [Path.cwd().resolve()]


def _resolve_allowed_repo_path(raw_path: str) -> Path:
    """Enforce workspace root containment so API callers cannot index arbitrary host dirs."""
    try:
        resolved = Path(raw_path).resolve()
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid repo_path: {exc}") from exc

    allowed_roots = _get_allowed_roots()
    if not any(resolved.is_relative_to(root) for root in allowed_roots):
        raise HTTPException(
            status_code=403,
            detail=(
                f"Access denied: '{raw_path}' is outside allowed workspace roots. "
                "Set REPOPILOT_ALLOWED_ROOTS to permit additional directories."
            ),
        )
    if not resolved.is_dir():
        raise HTTPException(status_code=400, detail=f"Directory not found: {raw_path}")
    return resolved


def _translate_upstream_http_error(exc: httpx.HTTPStatusError) -> HTTPException:
    code = exc.response.status_code
    if code in {401, 403, 404, 429}:
        return HTTPException(status_code=code, detail=f"Upstream GitHub API returned HTTP {code}.")
    return HTTPException(status_code=502, detail=f"Upstream GitHub API error (HTTP {code}).")


class IndexRequest(BaseModel):
    """Payload for POST /index."""

    repo_path: str = Field(..., min_length=1)


class SearchRequest(BaseModel):
    """Payload for POST /search."""

    repo_path: str = Field(..., min_length=1)
    query: str = Field(..., min_length=1)
    language: str | None = None
    path_prefix: str | None = None
    limit: int = Field(default=20, ge=1, le=100)


class TraceRequest(BaseModel):
    """Payload for POST /trace."""

    repo_path: str = Field(..., min_length=1)
    traceback: str = Field(..., min_length=1)


class PatchRequest(BaseModel):
    """Payload for POST /patch."""

    file_path: str = Field(..., min_length=1)
    original_source: str
    target_func: str = Field(..., min_length=1)
    replacement_code: str = Field(..., min_length=1)
    mode: str = Field(default="replace")


class TriageRequest(BaseModel):
    """Payload for POST /issues/triage."""

    repo_url: str = Field(..., min_length=1)
    github_token: str | None = None
    force_refresh: bool = False


class InvestigateIssueRequest(BaseModel):
    """Payload for POST /issues/{issue_number}/investigate."""

    repo_url: str = Field(..., min_length=1)
    local_repo_path: str | None = None
    github_token: str | None = None


class WorkspaceIngestRequest(BaseModel):
    """Payload for POST /workspace/ingest."""

    source: str = Field(..., min_length=1)


class PatchVerifyRequest(BaseModel):
    """Payload for POST /patch/verify."""

    repo_path: str = Field(..., min_length=1)
    unified_diff: str = Field(..., min_length=1)
    test_cmd: list[str] | None = None


@app.get("/health")
def health() -> dict[str, str]:
    """Liveness check for Next.js frontend integration."""
    return {"status": "ok", "engine": "repopilot-python"}


@app.post("/index", response_model=RepoIndexSummary)
def index_endpoint(req: IndexRequest) -> RepoIndexSummary:
    """Index a local repository directory inside allowed workspace roots."""
    root = _resolve_allowed_repo_path(req.repo_path)
    return index_directory(root)


@app.post("/search", response_model=list[SearchHit])
def search_endpoint(req: SearchRequest) -> list[SearchHit]:
    """Search a repository using SQLite FTS5 BM25 ranking."""
    root = _resolve_allowed_repo_path(req.repo_path)
    engine = RepoSearchEngine()
    try:
        engine.index_repository(root)
        return engine.search(
            req.query,
            language=req.language,
            path_prefix=req.path_prefix,
            limit=req.limit,
        )
    finally:
        engine.close()


@app.post("/trace", response_model=list[MappedFrame])
def trace_endpoint(req: TraceRequest) -> list[MappedFrame]:
    """Map a stack trace to innermost enclosing repository symbols."""
    root = _resolve_allowed_repo_path(req.repo_path)
    summary = index_directory(root)
    return map_traceback_to_symbols(req.traceback, summary.symbols, repo_root=root)


@app.post("/patch", response_model=PatchResult)
def patch_endpoint(req: PatchRequest) -> PatchResult:
    """Apply a surgical LibCST patch and return the validated unified diff."""
    return patch_function_source(
        req.original_source,
        file_path=req.file_path,
        target_func=req.target_func,
        replacement_code=req.replacement_code,
        mode=req.mode,
    )


@app.post("/issues/triage", response_model=list[IssueTriageItem])
async def triage_issues_endpoint(req: TriageRequest) -> list[IssueTriageItem]:
    """Fetch and classify open GitHub issues by severity, difficulty, and traceback presence."""
    try:
        return await fetch_triage_issues(
            req.repo_url,
            github_token=req.github_token,
            force_refresh=req.force_refresh,
        )
    except SSRFViolationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RateLimitError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except GitHubAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        raise _translate_upstream_http_error(exc) from exc


@app.post("/issues/{issue_number}/investigate", response_model=IssueInvestigationReport)
async def investigate_issue_endpoint(
    issue_number: int, req: InvestigateIssueRequest
) -> IssueInvestigationReport:
    """Lazily investigate a specific issue: traceback -> AST frame, linked PRs & reviews."""
    safe_local_path: Path | None = None
    if req.local_repo_path:
        safe_local_path = _resolve_allowed_repo_path(req.local_repo_path)
    try:
        return await investigate_issue(
            req.repo_url,
            issue_number,
            local_repo_path=safe_local_path,
            github_token=req.github_token,
        )
    except SSRFViolationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RateLimitError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except GitHubAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        raise _translate_upstream_http_error(exc) from exc


@app.post("/search/hybrid", response_model=HybridSearchResponse)
def hybrid_search_endpoint(req: SearchRequest) -> HybridSearchResponse:
    """Search a repository using SQLite FTS5 + dense vector RRF fusion."""
    root = _resolve_allowed_repo_path(req.repo_path)
    engine = RepoSearchEngine()
    try:
        engine.index_repository(root)
        return engine.hybrid_search(
            req.query,
            language=req.language,
            path_prefix=req.path_prefix,
            top_k=req.limit,
        )
    finally:
        engine.close()


@app.post("/workspace/ingest", response_model=WorkspaceIngestResult)
def workspace_ingest_endpoint(req: WorkspaceIngestRequest) -> WorkspaceIngestResult:
    """Ingest a local directory (within allowed roots) or shallow-clone a public GitHub URL."""
    source = req.source.strip()
    is_remote = source.startswith(("http://", "https://", "github.com/"))
    if not is_remote:
        source = str(_resolve_allowed_repo_path(source))
    try:
        return ingest_workspace(source)
    except SSRFViolationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/patch/verify", response_model=PatchVerificationResult)
def patch_verify_endpoint(req: PatchVerifyRequest) -> PatchVerificationResult:
    """Apply a unified diff in an isolated git worktree and run allowlisted tests."""
    root = _resolve_allowed_repo_path(req.repo_path)
    try:
        return verify_patch(root, req.unified_diff, test_cmd=req.test_cmd)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
