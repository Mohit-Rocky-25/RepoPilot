"""FastAPI service exposing RepoPilot's AST, FTS5, trace mapping, and LibCST engine."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from repopilot.cst_patcher import patch_function_source
from repopilot.github_client import SSRFViolationError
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
    """Index a local repository directory."""
    root = Path(req.repo_path)
    if not root.is_dir():
        raise HTTPException(status_code=400, detail=f"Directory not found: {req.repo_path}")
    return index_directory(root)


@app.post("/search", response_model=list[SearchHit])
def search_endpoint(req: SearchRequest) -> list[SearchHit]:
    """Search a repository using SQLite FTS5 BM25 ranking."""
    root = Path(req.repo_path)
    if not root.is_dir():
        raise HTTPException(status_code=400, detail=f"Directory not found: {req.repo_path}")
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
    root = Path(req.repo_path)
    if not root.is_dir():
        raise HTTPException(status_code=400, detail=f"Directory not found: {req.repo_path}")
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
        return await fetch_triage_issues(req.repo_url, github_token=req.github_token)
    except SSRFViolationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RateLimitError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc


@app.post("/issues/{issue_number}/investigate", response_model=IssueInvestigationReport)
async def investigate_issue_endpoint(
    issue_number: int, req: InvestigateIssueRequest
) -> IssueInvestigationReport:
    """Lazily investigate a specific issue: traceback -> AST frame, linked PRs & reviews."""
    try:
        return await investigate_issue(
            req.repo_url,
            issue_number,
            local_repo_path=req.local_repo_path,
            github_token=req.github_token,
        )
    except SSRFViolationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RateLimitError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc


@app.post("/search/hybrid", response_model=HybridSearchResponse)
def hybrid_search_endpoint(req: SearchRequest) -> HybridSearchResponse:
    """Search a repository using SQLite FTS5 + dense vector RRF fusion."""
    root = Path(req.repo_path)
    if not root.is_dir():
        raise HTTPException(status_code=400, detail=f"Directory not found: {req.repo_path}")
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
    """Ingest a local directory or shallow-clone a public GitHub URL."""
    try:
        return ingest_workspace(req.source)
    except SSRFViolationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/patch/verify", response_model=PatchVerificationResult)
def patch_verify_endpoint(req: PatchVerifyRequest) -> PatchVerificationResult:
    """Apply a unified diff in an isolated git worktree and run tests."""
    return verify_patch(Path(req.repo_path), req.unified_diff, test_cmd=req.test_cmd)
