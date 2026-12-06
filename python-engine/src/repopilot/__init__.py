"""RepoPilot deterministic codebase intelligence engine."""

from repopilot.ast_indexer import index_python_file, index_python_source
from repopilot.cst_patcher import patch_function_in_file, patch_function_source
from repopilot.github_client import GitHubClient, GitHubTreeResult, SSRFViolationError
from repopilot.issue_triage import (
    RateLimitError,
    extract_traceback_from_markdown,
    fetch_triage_issues,
    investigate_issue,
)
from repopilot.models import (
    HybridSearchResponse,
    IssueInvestigationReport,
    IssueTriageItem,
    LinkedPRSummary,
    MappedFrame,
    PatchResult,
    PatchVerificationResult,
    RepoIndexSummary,
    ReviewCommentInsight,
    SearchHit,
    SymbolRecord,
    WorkspaceIngestResult,
)
from repopilot.patch_verifier import verify_patch
from repopilot.polyglot_indexer import index_directory, index_file
from repopilot.search_engine import RepoSearchEngine
from repopilot.trace_mapper import map_traceback_to_symbols, parse_stack_frames
from repopilot.workspace_ingestor import ingest_workspace

__all__ = [
    "GitHubClient",
    "GitHubTreeResult",
    "HybridSearchResponse",
    "IssueInvestigationReport",
    "IssueTriageItem",
    "LinkedPRSummary",
    "MappedFrame",
    "PatchResult",
    "PatchVerificationResult",
    "RateLimitError",
    "RepoIndexSummary",
    "RepoSearchEngine",
    "ReviewCommentInsight",
    "SSRFViolationError",
    "SearchHit",
    "SymbolRecord",
    "WorkspaceIngestResult",
    "extract_traceback_from_markdown",
    "fetch_triage_issues",
    "index_directory",
    "index_file",
    "index_python_file",
    "index_python_source",
    "ingest_workspace",
    "investigate_issue",
    "map_traceback_to_symbols",
    "parse_stack_frames",
    "patch_function_in_file",
    "patch_function_source",
    "verify_patch",
]
