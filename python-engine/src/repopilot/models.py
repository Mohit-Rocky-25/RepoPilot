"""Strictly typed Pydantic v2 schemas for RepoPilot."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class SymbolRecord(BaseModel):
    """Represents an extracted code symbol from Python AST or Tree-sitter."""

    name: str = Field(..., min_length=1)
    qualified_name: str = Field(..., min_length=1)
    kind: Literal["function", "async_function", "class", "method", "interface"]
    language: str = Field(..., min_length=1)
    file_path: str = Field(..., min_length=1)
    start_line: int = Field(..., ge=1)
    end_line: int = Field(..., ge=1)
    signature: str
    calls: list[str] = Field(default_factory=list)


class SearchHit(BaseModel):
    """Represents a ranked FTS5 or hybrid RRF search hit."""

    file_path: str
    symbol_name: str
    line_number: int = Field(..., ge=1)
    snippet: str
    score: float
    fts_score: float | None = None
    vector_score: float | None = None


class HybridSearchResponse(BaseModel):
    """Response from hybrid FTS5 + dense vector Reciprocal Rank Fusion search."""

    search_mode: Literal["hybrid_rrf", "fts5_only"]
    hits: list[SearchHit] = Field(default_factory=list)


class MappedFrame(BaseModel):
    """Represents a parsed stack frame mapped to its innermost enclosing symbol."""

    file_path: str
    crash_line: int = Field(..., ge=1)
    function_name: str
    enclosing_symbol: SymbolRecord | None = None
    source_snippet: str = ""


class PatchResult(BaseModel):
    """Result of a LibCST surgical patch operation."""

    file_path: str
    unified_diff: str
    syntax_valid: bool
    error: str | None = None


class RepoIndexSummary(BaseModel):
    """Summary of an indexed repository directory."""

    repo_path: str
    file_count: int = Field(..., ge=0)
    symbol_count: int = Field(..., ge=0)
    languages: dict[str, int] = Field(default_factory=dict)
    symbols: list[SymbolRecord] = Field(default_factory=list)


class IssueTriageItem(BaseModel):
    """Categorized open GitHub issue for contributor & GSoC triage."""

    number: int = Field(..., ge=1)
    title: str
    html_url: str
    state: str
    labels: list[str] = Field(default_factory=list)
    created_at: str
    updated_at: str
    comments_count: int = Field(default=0, ge=0)
    severity: Literal["critical", "medium", "low"]
    difficulty: Literal["beginner", "intermediate", "advanced"]
    has_traceback: bool
    claimability: Literal["unclaimed", "stale_pr", "active_pr"]
    body_preview: str = ""


class ReviewCommentInsight(BaseModel):
    """Maintainer or reviewer comment extracted from a linked pull request."""

    author: str
    body: str
    path: str | None = None
    created_at: str
    html_url: str


class LinkedPRSummary(BaseModel):
    """Summary of a pull request referencing a target issue."""

    number: int = Field(..., ge=1)
    title: str
    state: str
    html_url: str
    author: str
    updated_at: str
    is_stale: bool
    review_comments: list[ReviewCommentInsight] = Field(default_factory=list)


class IssueInvestigationReport(BaseModel):
    """Full lazy investigation report for a selected GitHub issue."""

    issue: IssueTriageItem
    extracted_traceback: str | None = None
    mapped_frames: list[MappedFrame] = Field(default_factory=list)
    linked_prs: list[LinkedPRSummary] = Field(default_factory=list)
    pr_draft_markdown: str


class WorkspaceIngestResult(BaseModel):
    """Result of ingesting a local directory or shallow-cloned GitHub repository."""

    source: str
    workspace_path: str
    is_cloned: bool
    summary: RepoIndexSummary
    skipped_large_binaries: int = Field(default=0, ge=0)


class PatchVerificationResult(BaseModel):
    """Result of applying and testing a unified diff in an isolated git worktree."""

    applied_cleanly: bool
    tests_passed: bool
    exit_code: int
    stdout_tail: str = ""
    stderr_tail: str = ""
