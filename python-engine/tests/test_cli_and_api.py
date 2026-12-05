"""Tests for Typer CLI commands and FastAPI endpoints."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient
from typer.testing import CliRunner

from repopilot.api import app as fastapi_app
from repopilot.cli import app as cli_app

runner = CliRunner()
api_client = TestClient(fastapi_app)


def test_cli_index_search_trace_and_patch(tmp_path: Path) -> None:
    py_file = tmp_path / "demo.py"
    py_file.write_text(
        "class Calculator:\n"
        "    def add(self, a: int, b: int) -> int:\n"
        "        return a + b\n",
        encoding="utf-8",
    )
    trace_file = tmp_path / "trace.txt"
    trace_file.write_text(
        f'Traceback (most recent call last):\n  File "{py_file}", line 3, in add\n',
        encoding="utf-8",
    )
    patch_code = tmp_path / "patch_body.py"
    patch_code.write_text("return int(a) + int(b)\n", encoding="utf-8")

    idx_res = runner.invoke(cli_app, ["index", str(tmp_path), "--json"])
    assert idx_res.exit_code == 0
    payload = json.loads(idx_res.stdout)
    assert payload["symbol_count"] >= 2

    idx_table = runner.invoke(cli_app, ["index", str(tmp_path)])
    assert idx_table.exit_code == 0
    assert "Total Symbols" in idx_table.stdout

    search_res = runner.invoke(cli_app, ["search", str(tmp_path), "Calculator"])
    assert search_res.exit_code == 0
    assert "demo.py" in search_res.stdout

    no_hits = runner.invoke(cli_app, ["search", str(tmp_path), "nonexistent_xyz_symbol"])
    assert no_hits.exit_code == 0
    assert "No matching" in no_hits.stdout

    trace_res = runner.invoke(cli_app, ["trace", str(tmp_path), "--trace", str(trace_file)])
    assert trace_res.exit_code == 0
    assert "Calculator.add" in trace_res.stdout

    patch_res = runner.invoke(
        cli_app,
        ["patch", str(py_file), "--func", "add", "--code-file", str(patch_code)],
    )
    assert patch_res.exit_code == 0
    assert "+        return int(a) + int(b)" in patch_res.stdout

    patch_fail = runner.invoke(
        cli_app,
        ["patch", str(py_file), "--func", "missing_fn", "--code-file", str(patch_code)],
    )
    assert patch_fail.exit_code == 1


def test_fastapi_endpoints(tmp_path: Path) -> None:
    py_file = tmp_path / "app.py"
    py_file.write_text(
        "def greet(name: str) -> str:\n"
        "    return f'hello {name}'\n",
        encoding="utf-8",
    )

    health_res = api_client.get("/health")
    assert health_res.status_code == 200
    assert health_res.json()["status"] == "ok"

    idx_res = api_client.post("/index", json={"repo_path": str(tmp_path)})
    assert idx_res.status_code == 200
    assert idx_res.json()["symbol_count"] == 1

    search_res = api_client.post(
        "/search", json={"repo_path": str(tmp_path), "query": "greet"}
    )
    assert search_res.status_code == 200
    assert len(search_res.json()) == 1

    trace_res = api_client.post(
        "/trace",
        json={
            "repo_path": str(tmp_path),
            "traceback": f'File "{py_file}", line 2, in greet',
        },
    )
    assert trace_res.status_code == 200
    assert trace_res.json()[0]["enclosing_symbol"]["qualified_name"] == "greet"

    patch_res = api_client.post(
        "/patch",
        json={
            "file_path": "app.py",
            "original_source": py_file.read_text(encoding="utf-8"),
            "target_func": "greet",
            "replacement_code": "return f'hi {name}'\n",
        },
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["syntax_valid"] is True
    assert "+    return f'hi {name}'" in patch_res.json()["unified_diff"]
