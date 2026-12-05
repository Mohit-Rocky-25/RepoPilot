"""Tests for Python & Node/V8 stack trace mapping to innermost symbols."""

from __future__ import annotations

from pathlib import Path

from repopilot.polyglot_indexer import index_directory
from repopilot.trace_mapper import map_traceback_to_symbols, parse_stack_frames


def test_trace_mapper_resolves_innermost_method_and_filters_vendor(tmp_path: Path) -> None:
    src_dir = tmp_path / "src"
    src_dir.mkdir()
    py_file = src_dir / "worker.py"
    py_file.write_text(
        "class JobRunner:\n"
        "    def setup(self) -> None:\n"
        "        pass\n\n"
        "    def execute(self, payload: dict) -> str:\n"
        "        value = payload['missing_key']\n"
        "        return str(value)\n",
        encoding="utf-8",
    )

    ts_file = src_dir / "router.ts"
    ts_file.write_text(
        "export class Router {\n"
        "  dispatch(path: string): void {\n"
        "    throw new Error('Route not found: ' + path);\n"
        "  }\n"
        "}\n",
        encoding="utf-8",
    )

    summary = index_directory(tmp_path)

    py_trace = (
        "Traceback (most recent call last):\n"
        '  File "/usr/lib/python3.11/site-packages/uvicorn/main.py", line 12, in run\n'
        f'  File "{py_file}", line 6, in execute\n'
        "KeyError: 'missing_key'\n"
    )
    mapped_py = map_traceback_to_symbols(py_trace, summary.symbols, repo_root=tmp_path)
    assert len(mapped_py) == 1
    assert mapped_py[0].file_path == "src/worker.py"
    assert mapped_py[0].crash_line == 6
    assert mapped_py[0].enclosing_symbol is not None
    # Must resolve to JobRunner.execute, NOT outer JobRunner class
    assert mapped_py[0].enclosing_symbol.qualified_name == "JobRunner.execute"
    assert "payload['missing_key']" in mapped_py[0].source_snippet

    v8_trace = (
        "Error: Route not found\n"
        "    at node:internal/process/task_queues:95:5\n"
        "    at /app/node_modules/express/lib/router.js:42:10\n"
        f"    at Router.dispatch ({ts_file}:3:11)\n"
    )
    frames_v8 = parse_stack_frames(v8_trace)
    assert len(frames_v8) == 1
    mapped_v8 = map_traceback_to_symbols(v8_trace, summary.symbols, repo_root=tmp_path)
    assert len(mapped_v8) == 1
    assert mapped_v8[0].enclosing_symbol is not None
    assert mapped_v8[0].enclosing_symbol.qualified_name == "Router.dispatch"
