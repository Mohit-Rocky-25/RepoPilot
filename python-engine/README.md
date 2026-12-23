# RepoPilot Python Engine

> **Frozen.** This engine gets no new features. The website and its [MCP server](../README.md#4-use-it-from-a-coding-agent-mcp) run on the TypeScript engine in `packages/`.

Deterministic codebase intelligence engine built with Python `ast`, `libcst`, `tree-sitter-language-pack`, `sqlite3` (FTS5), `Typer`, and `FastAPI`.

## Installation

```bash
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -e ".[dev]"
```

## CLI Usage

```bash
repopilot index /path/to/repo --json
repopilot search /path/to/repo "authenticate"
repopilot trace /path/to/repo --trace traceback.txt
repopilot patch file.py --func target_fn --code-file replacement.py
repopilot serve --port 8000
```
