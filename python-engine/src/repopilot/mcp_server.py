"""FastMCP stdio server exposing RepoPilot's deterministic codebase intelligence tools."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from mcp.server.mcpserver import MCPServer

from repopilot.cst_patcher import patch_function_in_file
from repopilot.issue_triage import fetch_triage_issues, investigate_issue
from repopilot.polyglot_indexer import index_directory
from repopilot.search_engine import RepoSearchEngine
from repopilot.trace_mapper import map_traceback_to_symbols

mcp = MCPServer("RepoPilot")


@mcp.tool()
def index_repository(repo_path: str) -> dict[str, Any]:
    """Index a local repository directory into AST/Tree-sitter symbols."""
    summary = index_directory(repo_path)
    return summary.model_dump()


@mcp.tool()
def hybrid_search(repo_path: str, query: str, top_k: int = 10) -> dict[str, Any]:
    """Run hybrid SQLite FTS5 + dense vector RRF search on a local repository."""
    engine = RepoSearchEngine()
    try:
        engine.index_repository(repo_path)
        res = engine.hybrid_search(query, top_k=top_k)
        return res.model_dump()
    finally:
        engine.close()


@mcp.tool()
def map_traceback(repo_path: str, traceback_text: str) -> list[dict[str, Any]]:
    """Map Python or Node/V8 stack frames to innermost enclosing AST/Tree-sitter symbols."""
    root = Path(repo_path).resolve()
    summary = index_directory(root)
    frames = map_traceback_to_symbols(traceback_text, summary.symbols, repo_root=root)
    return [f.model_dump() for f in frames]


@mcp.tool()
async def triage_github_issues(
    owner_repo: str, difficulty: str | None = None
) -> list[dict[str, Any]]:
    """Fetch and classify open GitHub issues by severity, difficulty, and traceback presence."""
    items = await fetch_triage_issues(owner_repo)
    if difficulty:
        target = difficulty.strip().lower()
        items = [item for item in items if item.difficulty == target]
    return [item.model_dump() for item in items]


@mcp.tool()
async def investigate_github_issue(
    owner_repo: str,
    issue_number: int,
    local_repo_path: str | None = None,
) -> dict[str, Any]:
    """Lazily investigate a specific GitHub issue: traceback, AST mapping, linked PRs & reviews."""
    report = await investigate_issue(
        owner_repo,
        issue_number,
        local_repo_path=local_repo_path,
    )
    return report.model_dump()


@mcp.tool()
def generate_cst_patch(
    file_path: str, target_func: str, patched_code: str
) -> dict[str, Any]:
    """Generate a comment-preserving LibCST unified diff for a target Python function."""
    result = patch_function_in_file(
        file_path,
        target_func=target_func,
        replacement_code=patched_code,
    )
    return result.model_dump()


def run_mcp_server() -> None:
    """Run the RepoPilot FastMCP server over stdio transport."""
    mcp.run(transport="stdio")
