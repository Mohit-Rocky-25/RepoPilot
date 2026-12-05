"""RepoPilot deterministic codebase intelligence engine."""

from repopilot.ast_indexer import index_python_file, index_python_source
from repopilot.cst_patcher import patch_function_in_file, patch_function_source
from repopilot.github_client import GitHubClient, GitHubTreeResult, SSRFViolationError
from repopilot.models import (
    MappedFrame,
    PatchResult,
    RepoIndexSummary,
    SearchHit,
    SymbolRecord,
)
from repopilot.polyglot_indexer import index_directory, index_file
from repopilot.search_engine import RepoSearchEngine
from repopilot.trace_mapper import map_traceback_to_symbols, parse_stack_frames

__all__ = [
    "GitHubClient",
    "GitHubTreeResult",
    "MappedFrame",
    "PatchResult",
    "RepoIndexSummary",
    "RepoSearchEngine",
    "SSRFViolationError",
    "SearchHit",
    "SymbolRecord",
    "index_directory",
    "index_file",
    "index_python_file",
    "index_python_source",
    "map_traceback_to_symbols",
    "parse_stack_frames",
    "patch_function_in_file",
    "patch_function_source",
]
