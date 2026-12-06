"""Typer CLI entrypoint for RepoPilot."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

import typer
import uvicorn
from rich.console import Console
from rich.table import Table

from repopilot.cst_patcher import patch_function_in_file
from repopilot.issue_triage import fetch_triage_issues
from repopilot.mcp_server import run_mcp_server
from repopilot.patch_verifier import verify_patch
from repopilot.polyglot_indexer import index_directory
from repopilot.search_engine import RepoSearchEngine
from repopilot.trace_mapper import map_traceback_to_symbols
from repopilot.workspace_ingestor import ingest_workspace

app = typer.Typer(
    name="repopilot",
    help="Deterministic codebase intelligence, FTS5 search, trace mapping, and LibCST patching.",
    no_args_is_help=True,
)
console = Console()


@app.command("index")
def index_cmd(
    path: Path = typer.Argument(..., exists=True, file_okay=False, resolve_path=True),
    json_output: bool = typer.Option(False, "--json", help="Emit JSON output."),
) -> None:
    """Index all supported source files in a repository directory."""
    summary = index_directory(path)
    if json_output:
        typer.echo(summary.model_dump_json(indent=2))
        return

    table = Table(title=f"RepoPilot Index: {summary.repo_path}")
    table.add_column("Language", style="cyan")
    table.add_column("Files", justify="right", style="green")
    for lang, count in sorted(summary.languages.items()):
        table.add_row(lang, str(count))
    console.print(table)
    console.print(
        f"[bold]Total Files:[/bold] {summary.file_count} | "
        f"[bold]Total Symbols:[/bold] {summary.symbol_count}"
    )


@app.command("search")
def search_cmd(
    path: Path = typer.Argument(..., exists=True, file_okay=False, resolve_path=True),
    query: str = typer.Argument(..., help="Search query for SQLite FTS5 BM25 ranking."),
    language: str | None = typer.Option(None, "--lang", help="Filter by language."),
    limit: int = typer.Option(15, "--limit", help="Maximum search hits."),
) -> None:
    """Search indexed repository symbols and source lines using SQLite FTS5."""
    engine = RepoSearchEngine()
    try:
        engine.index_repository(path)
        hits = engine.search(query, language=language, limit=limit)
    finally:
        engine.close()

    if not hits:
        console.print("[yellow]No matching symbols or code lines found.[/yellow]")
        return

    table = Table(title=f"Search Hits for '{query}'")
    table.add_column("File", style="cyan")
    table.add_column("Line", justify="right")
    table.add_column("Symbol", style="green")
    table.add_column("Score", justify="right")
    for hit in hits:
        table.add_row(hit.file_path, str(hit.line_number), hit.symbol_name, f"{hit.score:.3f}")
    console.print(table)


@app.command("trace")
def trace_cmd(
    path: Path = typer.Argument(..., exists=True, file_okay=False, resolve_path=True),
    trace: Path = typer.Option(..., "--trace", exists=True, dir_okay=False),
) -> None:
    """Map a stack trace file to innermost enclosing repository symbols."""
    trace_text = trace.read_text(encoding="utf-8")
    summary = index_directory(path)
    mapped = map_traceback_to_symbols(trace_text, summary.symbols, repo_root=path)
    for frame in mapped:
        sym = frame.enclosing_symbol.qualified_name if frame.enclosing_symbol else "unknown"
        console.print(
            f"[cyan]{frame.file_path}:{frame.crash_line}[/cyan] -> "
            f"[bold green]{sym}[/bold green] (frame: {frame.function_name})"
        )


@app.command("patch")
def patch_cmd(
    file: Path = typer.Argument(..., exists=True, dir_okay=False),
    func: str = typer.Option(..., "--func", help="Target Python function name."),
    code_file: Path = typer.Option(..., "--code-file", exists=True, dir_okay=False),
    mode: str = typer.Option("replace", "--mode", help="Patch mode: replace or guard."),
) -> None:
    """Generate a comment-preserving LibCST unified diff for a target function."""
    replacement = code_file.read_text(encoding="utf-8")
    result = patch_function_in_file(
        file, target_func=func, replacement_code=replacement, mode=mode
    )
    if not result.syntax_valid:
        console.print(f"[red]Patch rejected:[/red] {result.error}")
        raise typer.Exit(code=1)
    typer.echo(result.unified_diff)


@app.command("triage")
def triage_cmd(
    repo: str = typer.Argument(..., help="GitHub repository URL or owner/repo shorthand."),
    difficulty: str | None = typer.Option(
        None, "--difficulty", help="Filter by beginner, intermediate, or advanced."
    ),
    json_output: bool = typer.Option(False, "--json", help="Emit JSON output."),
) -> None:
    """Fetch and categorize open GitHub issues for contributor and GSoC triage."""
    items = asyncio.run(fetch_triage_issues(repo))
    if difficulty:
        target = difficulty.strip().lower()
        items = [item for item in items if item.difficulty == target]

    if json_output:
        typer.echo(json.dumps([item.model_dump() for item in items], indent=2))
        return

    if not items:
        console.print("[yellow]No matching open issues found.[/yellow]")
        return

    table = Table(title=f"Issue Triage: {repo}")
    table.add_column("#", justify="right", style="cyan")
    table.add_column("Severity", style="red")
    table.add_column("Difficulty", style="green")
    table.add_column("Traceback", justify="center")
    table.add_column("Title")
    for item in items:
        table.add_row(
            str(item.number),
            item.severity,
            item.difficulty,
            "yes" if item.has_traceback else "-",
            item.title[:60],
        )
    console.print(table)


@app.command("mcp")
def mcp_cmd() -> None:
    """Start the RepoPilot FastMCP server over stdio transport."""
    run_mcp_server()


@app.command("clone-index")
def clone_index_cmd(
    source: str = typer.Argument(
        ..., help="Local directory path or https://github.com/owner/repo URL."
    ),
    json_output: bool = typer.Option(False, "--json", help="Emit JSON output."),
) -> None:
    """Ingest a local directory or shallow-clone a public GitHub repo and index it."""
    res = ingest_workspace(source)
    if json_output:
        typer.echo(res.model_dump_json(indent=2))
        return
    console.print(
        f"[bold green]Ingested:[/bold green] {res.workspace_path} "
        f"(cloned={res.is_cloned}, files={res.summary.file_count}, "
        f"symbols={res.summary.symbol_count})"
    )


@app.command("verify-patch")
def verify_patch_cmd(
    repo: Path = typer.Argument(..., exists=True, file_okay=False, resolve_path=True),
    diff: Path = typer.Option(..., "--diff", exists=True, dir_okay=False),
) -> None:
    """Apply a unified diff in an isolated temporary git worktree and run tests."""
    diff_text = diff.read_text(encoding="utf-8")
    res = verify_patch(repo, diff_text)
    typer.echo(res.model_dump_json(indent=2))
    if not (res.applied_cleanly and res.tests_passed):
        raise typer.Exit(code=1)


@app.command("serve")
def serve_cmd(
    host: str = typer.Option("127.0.0.1", "--host"),
    port: int = typer.Option(8000, "--port"),
) -> None:
    """Launch the FastAPI RepoPilot Engine HTTP server."""
    uvicorn.run("repopilot.api:app", host=host, port=port, reload=False)


if __name__ == "__main__":
    app()
