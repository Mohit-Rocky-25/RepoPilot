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
    """Represents a ranked FTS5 search hit."""

    file_path: str
    symbol_name: str
    line_number: int = Field(..., ge=1)
    snippet: str
    score: float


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
