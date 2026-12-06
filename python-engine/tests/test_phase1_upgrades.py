"""Tests for Phase 1 upgrades: MCP server, workspace ingestor, hybrid RRF search, patch verifier."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from repopilot.api import app as fastapi_app
from repopilot.cli import app as cli_app
from repopilot.cst_patcher import patch_function_source
from repopilot.github_client import SSRFViolationError
from repopilot.mcp_server import (
    generate_cst_patch,
)
from repopilot.mcp_server import (
    hybrid_search as mcp_hybrid_search,
)
from repopilot.mcp_server import (
    index_repository as mcp_index_repository,
)
from repopilot.mcp_server import (
    map_traceback as mcp_map_traceback,
)
from repopilot.patch_verifier import verify_patch
from repopilot.search_engine import RepoSearchEngine
from repopilot.workspace_ingestor import MAX_BINARY_BYTES, ingest_workspace

api_client = TestClient(fastapi_app)


def test_hybrid_rrf_search_returns_score_breakdown(tmp_path: Path) -> None:
    (tmp_path / "oauth.py").write_text(
        "def verify_google_oauth_token(token: str) -> bool:\n"
        "    return token.startswith('ya29.')\n",
        encoding="utf-8",
    )
    (tmp_path / "billing.py").write_text(
        "def compute_tax(amount: float) -> float:\n"
        "    return amount * 0.18\n",
        encoding="utf-8",
    )

    engine = RepoSearchEngine()
    try:
        engine.index_repository(tmp_path)
        res = engine.hybrid_search("verify google oauth", top_k=5)
        assert res.search_mode == "hybrid_rrf"
        assert len(res.hits) >= 1
        top = res.hits[0]
        assert top.file_path == "oauth.py"
        assert top.score > 0
        assert top.fts_score is not None
        assert top.vector_score is not None
    finally:
        engine.close()


def test_workspace_ingestor_local_and_security_guards(tmp_path: Path) -> None:
    (tmp_path / "main.py").write_text("def start() -> None:\n    pass\n", encoding="utf-8")
    large_bin = tmp_path / "huge.png"
    large_bin.write_bytes(b"\x89PNG" + b"\x00" * (MAX_BINARY_BYTES + 10))

    res = ingest_workspace(str(tmp_path))
    assert res.is_cloned is False
    assert res.summary.file_count == 1
    assert res.skipped_large_binaries == 1

    with pytest.raises(SSRFViolationError):
        ingest_workspace("https://github.com/owner/repo;rm -rf /")

    with pytest.raises(SSRFViolationError):
        ingest_workspace("https://evil.example.com/owner/repo")


def test_patch_verifier_applies_diff_and_runs_pytest_in_isolated_worktree(tmp_path: Path) -> None:
    src = tmp_path / "math_ops.py"
    src.write_text(
        "def add(a: int, b: int) -> int:\n"
        "    return a - b\n",
        encoding="utf-8",
    )
    test_file = tmp_path / "test_math_ops.py"
    test_file.write_text(
        "from math_ops import add\n\n"
        "def test_add() -> None:\n"
        "    assert add(2, 3) == 5\n",
        encoding="utf-8",
    )
    (tmp_path / "pyproject.toml").write_text("[project]\nname='demo'\n", encoding="utf-8")

    # Initialize a real git repo in tmp_path so git worktree + git apply run end-to-end
    subprocess.run(["git", "init"], cwd=str(tmp_path), check=True, capture_output=True)
    subprocess.run(
        ["git", "config", "user.email", "test@repopilot.dev"],
        cwd=str(tmp_path),
        check=True,
        capture_output=True,
    )
    subprocess.run(
        ["git", "config", "user.name", "RepoPilot Test"],
        cwd=str(tmp_path),
        check=True,
        capture_output=True,
    )
    subprocess.run(["git", "add", "."], cwd=str(tmp_path), check=True, capture_output=True)
    subprocess.run(
        ["git", "commit", "-m", "init"],
        cwd=str(tmp_path),
        check=True,
        capture_output=True,
    )

    patch_res = patch_function_source(
        src.read_text(encoding="utf-8"),
        file_path="math_ops.py",
        target_func="add",
        replacement_code="return a + b\n",
    )
    assert patch_res.syntax_valid is True

    verify_res = verify_patch(
        tmp_path,
        patch_res.unified_diff,
        test_cmd=[sys.executable, "-m", "pytest"],
    )
    assert verify_res.applied_cleanly is True
    assert verify_res.tests_passed is True
    assert verify_res.exit_code == 0

    # Original file must remain unmodified
    assert "return a - b" in src.read_text(encoding="utf-8")


def test_mcp_tools_and_fastapi_endpoints(tmp_path: Path) -> None:
    py_file = tmp_path / "worker.py"
    py_file.write_text(
        "class Worker:\n"
        "    def run(self) -> int:\n"
        "        return 1\n",
        encoding="utf-8",
    )

    idx = mcp_index_repository(str(tmp_path))
    assert idx["symbol_count"] >= 2

    srch = mcp_hybrid_search(str(tmp_path), "Worker run", top_k=5)
    assert srch["search_mode"] == "hybrid_rrf"
    assert len(srch["hits"]) >= 1

    mapped = mcp_map_traceback(str(tmp_path), f'File "{py_file}", line 3, in run')
    assert len(mapped) == 1
    assert mapped[0]["enclosing_symbol"]["qualified_name"] == "Worker.run"

    cst_res = generate_cst_patch(str(py_file), "run", "return 99\n")
    assert cst_res["syntax_valid"] is True

    api_hybrid = api_client.post(
        "/search/hybrid", json={"repo_path": str(tmp_path), "query": "Worker"}
    )
    assert api_hybrid.status_code == 200
    assert api_hybrid.json()["search_mode"] == "hybrid_rrf"

    api_ingest = api_client.post("/workspace/ingest", json={"source": str(tmp_path)})
    assert api_ingest.status_code == 200
    assert api_ingest.json()["summary"]["file_count"] == 1

    # Patch verifier failure paths & CLI commands
    bad_verify = verify_patch(tmp_path / "missing_repo", "diff --git a/x b/x\n")
    assert bad_verify.applied_cleanly is False

    bad_diff_verify = api_client.post(
        "/patch/verify",
        json={
            "repo_path": str(tmp_path),
            "unified_diff": "--- a/nonexistent.py\n+++ b/nonexistent.py\n@@ -1 +1 @@\n-x\n+y\n",
        },
    )
    assert bad_diff_verify.status_code == 200
    assert bad_diff_verify.json()["applied_cleanly"] is False

    runner = CliRunner()
    cli_clone = runner.invoke(cli_app, ["clone-index", str(tmp_path), "--json"])
    assert cli_clone.exit_code == 0
    assert "symbol_count" in cli_clone.stdout

    with pytest.raises(ValueError):
        ingest_workspace("   ")

    # Verify CLI verify-patch command on a failing diff exits 1
    bad_patch = tmp_path / "bad.diff"
    bad_patch.write_text("--- a/x.py\n+++ b/x.py\n@@ -1 +1 @@\n-a\n+b\n", encoding="utf-8")
    cli_vp = runner.invoke(cli_app, ["verify-patch", str(tmp_path), "--diff", str(bad_patch)])
    assert cli_vp.exit_code == 1


def test_workspace_ingestor_clone_flow_and_existing_dest(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    work_dir = tmp_path / "clones"
    work_dir.mkdir()

    def fake_clone(
        cmd: list[str],
        check: bool,
        capture_output: bool,
        text: bool,
        timeout: int,
    ) -> subprocess.CompletedProcess[str]:
        dest = Path(cmd[-1])
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "app.py").write_text("def hello() -> str:\n    return 'hi'\n", encoding="utf-8")
        return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

    monkeypatch.setattr(subprocess, "run", fake_clone)
    first = ingest_workspace("https://github.com/octocat/Hello-World", work_dir=work_dir)
    assert first.is_cloned is True
    assert first.summary.file_count == 1

    # Second call reuses existing destination without re-cloning
    second = ingest_workspace("https://github.com/octocat/Hello-World", work_dir=work_dir)
    assert second.is_cloned is True
    assert second.summary.file_count == 1
