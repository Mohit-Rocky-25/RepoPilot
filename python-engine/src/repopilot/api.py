"""FastAPI service exposing RepoPilot's AST, FTS5, trace mapping, and LibCST engine."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from repopilot.cst_patcher import patch_function_source
from repopilot.models import MappedFrame, PatchResult, RepoIndexSummary, SearchHit
from repopilot.polyglot_indexer import index_directory
from repopilot.search_engine import RepoSearchEngine
from repopilot.trace_mapper import map_traceback_to_symbols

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
