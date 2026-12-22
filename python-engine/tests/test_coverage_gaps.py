"""Additional unit tests covering API guards, CLI flows, GitHub client, and patch verifier."""

from __future__ import annotations

import asyncio
import base64
import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from repopilot.api import _translate_upstream_http_error
from repopilot.api import app as fastapi_app
from repopilot.cli import app as cli_app
from repopilot.github_client import (
    GitHubAPIError,
    GitHubClient,
    SSRFViolationError,
    parse_github_repo_url,
    validate_github_url,
)
from repopilot.issue_triage import RateLimitError
from repopilot.mcp_server import (
    generate_cst_patch,
    investigate_github_issue,
    triage_github_issues,
)
from repopilot.models import (
    IssueInvestigationReport,
    IssueTriageItem,
    PatchVerificationResult,
    RepoIndexSummary,
    WorkspaceIngestResult,
)
from repopilot.patch_verifier import _detect_test_command, validate_test_command, verify_patch

runner = CliRunner()
api_client = TestClient(fastapi_app)


def test_github_url_validation_and_error_translation() -> None:
    with pytest.raises(SSRFViolationError):
        validate_github_url("   ")
    with pytest.raises(SSRFViolationError):
        validate_github_url("http://github.com/owner/repo")
    with pytest.raises(SSRFViolationError):
        validate_github_url("https://localhost/owner/repo")
    with pytest.raises(SSRFViolationError):
        validate_github_url("https://127.0.0.1/owner/repo")
    assert (
        validate_github_url("https://api.github.com/repos/a/b")
        == "https://api.github.com/repos/a/b"
    )
    with pytest.raises(SSRFViolationError):
        parse_github_repo_url("https://api.github.com/repos/a/b")
    with pytest.raises(ValueError, match="Invalid GitHub repository URL"):
        parse_github_repo_url("https://github.com/only-owner")
    with pytest.raises(SSRFViolationError):
        parse_github_repo_url("https://github.com/owner/..")

    assert parse_github_repo_url("https://github.com/vercel/swr.git") == ("vercel", "swr")


def test_github_client_mock_transport_and_errors() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/repos/acme/unauth":
            return httpx.Response(401, json={"message": "Bad credentials"})
        if path == "/repos/acme/limited":
            return httpx.Response(
                403,
                headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "1700000000"},
                json={"message": "API rate limit exceeded"},
            )
        if path == "/repos/acme/forbidden":
            return httpx.Response(403, json={"message": "Forbidden"})
        if path == "/repos/acme/missing":
            return httpx.Response(404, json={"message": "Not Found"})
        if path == "/repos/acme/boom":
            return httpx.Response(500, json={"message": "Server Error"})
        if path == "/repos/acme/ok":
            return httpx.Response(200, json={"default_branch": "main"})
        if path == "/repos/acme/ok/commits/main":
            return httpx.Response(
                200,
                json={"sha": "abc1234", "commit": {"tree": {"sha": "tree123"}}},
            )
        if path == "/repos/acme/ok/git/trees/tree123":
            return httpx.Response(
                200,
                json={
                    "truncated": False,
                    "tree": [
                        {
                            "path": "README.md",
                            "mode": "100644",
                            "type": "blob",
                            "sha": "b1",
                            "size": 5,
                        }
                    ],
                },
            )
        if path == "/repos/acme/ok/contents/README.md":
            encoded = base64.b64encode(b"hello").decode("ascii")
            return httpx.Response(200, json={"encoding": "base64", "content": encoded})
        if path == "/repos/acme/ok/contents/large.txt":
            return httpx.Response(200, json={"encoding": "none", "sha": "rawsha1"})
        if path == "/repos/acme/ok/git/blobs/rawsha1":
            return httpx.Response(200, content=b"large raw content")
        if path == "/repos/acme/ok/contents/plain.txt":
            return httpx.Response(200, json={"encoding": "utf-8", "content": "plain"})
        return httpx.Response(404, json={"message": "Unknown"})

    transport = httpx.MockTransport(handler)
    client = GitHubClient(token="ghp_test_token_value", transport=transport)

    async def exercise() -> None:
        tree = await client.fetch_recursive_tree("https://github.com/acme/ok")
        assert tree.commit_sha == "abc1234"
        assert tree.entries[0].path == "README.md"
        assert await client.fetch_raw_blob("acme", "ok", "abc1234", "README.md") == "hello"
        assert (
            await client.fetch_raw_blob("acme", "ok", "abc1234", "large.txt")
            == "large raw content"
        )
        assert await client.fetch_raw_blob("acme", "ok", "abc1234", "plain.txt") == "plain"

        with pytest.raises(SSRFViolationError):
            await client.fetch_raw_blob("acme", "ok", "abc1234", "../../etc/passwd")

        with pytest.raises(GitHubAPIError) as exc401:
            await client.fetch_recursive_tree("https://github.com/acme/unauth")
        assert exc401.value.status_code == 401

        with pytest.raises(GitHubAPIError) as exc429:
            await client.fetch_recursive_tree("https://github.com/acme/limited")
        assert exc429.value.status_code == 429
        assert exc429.value.reset_at is not None

        with pytest.raises(GitHubAPIError) as exc403:
            await client.fetch_recursive_tree("https://github.com/acme/forbidden")
        assert exc403.value.status_code == 403

        with pytest.raises(GitHubAPIError) as exc404:
            await client.fetch_recursive_tree("https://github.com/acme/missing")
        assert exc404.value.status_code == 404

        with pytest.raises(GitHubAPIError) as exc500:
            await client.fetch_recursive_tree("https://github.com/acme/boom")
        assert exc500.value.status_code == 500

    asyncio.run(exercise())


def test_patch_verifier_allowlist_and_detection(tmp_path: Path) -> None:
    (tmp_path / "package.json").write_text("{}", encoding="utf-8")
    assert _detect_test_command(tmp_path)[-1] == "test"

    (tmp_path / "pyproject.toml").write_text("[project]\nname='x'\n", encoding="utf-8")
    assert _detect_test_command(tmp_path)[-1] == "pytest"

    empty_dir = tmp_path / "empty"
    empty_dir.mkdir()
    assert _detect_test_command(empty_dir)[-1] == "pytest"

    with pytest.raises(ValueError, match="non-empty list"):
        validate_test_command([])
    with pytest.raises(ValueError, match="non-empty strings"):
        validate_test_command(["pytest", ""])
    with pytest.raises(ValueError, match="shell metacharacters"):
        validate_test_command(["pytest", "a;rm -rf /"])
    with pytest.raises(ValueError, match="Disallowed test command"):
        validate_test_command(["bash", "-c", "echo hi"])
    with pytest.raises(ValueError, match="go test"):
        validate_test_command(["go", "run", "main.go"])
    with pytest.raises(ValueError, match="cargo test"):
        validate_test_command(["cargo", "publish"])
    with pytest.raises(ValueError, match="npm test"):
        validate_test_command(["npm", "install", "evil"])
    with pytest.raises(ValueError, match="npx invocations"):
        validate_test_command(["npx", "evil-cli"])

    missing_res = verify_patch(tmp_path / "missing-repo", "--- a/x\n+++ b/x\n")
    assert not missing_res.applied_cleanly
    assert missing_res.exit_code == 1


def test_api_containment_and_error_routes(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    sandbox = tmp_path / "allowed"
    sandbox.mkdir()
    outside = tmp_path / "outside"
    outside.mkdir()
    monkeypatch.setenv("REPOPILOT_ALLOWED_ROOTS", str(sandbox))

    res_forbidden = api_client.post("/index", json={"repo_path": str(outside)})
    assert res_forbidden.status_code == 403

    res_missing = api_client.post("/index", json={"repo_path": str(sandbox / "nope")})
    assert res_missing.status_code == 400

    req = httpx.Request("GET", "https://api.github.com/repos/a/b")
    assert _translate_upstream_http_error(
        httpx.HTTPStatusError("nf", request=req, response=httpx.Response(404))
    ).status_code == 404
    assert _translate_upstream_http_error(
        httpx.HTTPStatusError("err", request=req, response=httpx.Response(503))
    ).status_code == 502

    with patch(
        "repopilot.api.fetch_triage_issues",
        new=AsyncMock(side_effect=RateLimitError("rate limited")),
    ):
        assert (
            api_client.post("/issues/triage", json={"repo_url": "https://github.com/a/b"}).status_code
            == 429
        )

    with patch(
        "repopilot.api.fetch_triage_issues",
        new=AsyncMock(side_effect=GitHubAPIError(404, "not found")),
    ):
        assert (
            api_client.post("/issues/triage", json={"repo_url": "https://github.com/a/b"}).status_code
            == 404
        )

    with patch(
        "repopilot.api.investigate_issue",
        new=AsyncMock(side_effect=SSRFViolationError("bad host")),
    ):
        assert (
            api_client.post(
                "/issues/1/investigate",
                json={"repo_url": "https://evil.test/a/b"},
            ).status_code
            == 400
        )

    with patch(
        "repopilot.api.investigate_issue",
        new=AsyncMock(side_effect=RateLimitError("slow down")),
    ):
        assert (
            api_client.post(
                "/issues/1/investigate",
                json={"repo_url": "https://github.com/a/b"},
            ).status_code
            == 429
        )

    with patch(
        "repopilot.api.verify_patch",
        side_effect=ValueError("disallowed"),
    ):
        assert (
            api_client.post(
                "/patch/verify",
                json={"repo_path": str(sandbox), "unified_diff": "--- a/x\n+++ b/x\n"},
            ).status_code
            == 400
        )


def test_cli_triage_clone_and_mcp_helpers(tmp_path: Path) -> None:
    sample_item = IssueTriageItem(
        number=42,
        title="Crash on null cache entry",
        html_url="https://github.com/acme/repo/issues/42",
        state="open",
        labels=["bug"],
        created_at="2026-01-01T00:00:00Z",
        updated_at="2026-01-02T00:00:00Z",
        severity="critical",
        difficulty="beginner",
        has_traceback=True,
        claimability="unclaimed",
    )
    sample_report = IssueInvestigationReport(
        issue=sample_item,
        extracted_traceback=None,
        mapped_frames=[],
        linked_prs=[],
        pr_draft_markdown="## Summary\nStub investigation",
    )

    with patch("repopilot.cli.fetch_triage_issues", new=AsyncMock(return_value=[sample_item])):
        json_res = runner.invoke(
            cli_app, ["triage", "acme/repo", "--difficulty", "beginner", "--json"]
        )
        assert json_res.exit_code == 0
        assert json.loads(json_res.stdout)[0]["number"] == 42

        table_res = runner.invoke(cli_app, ["triage", "acme/repo"])
        assert table_res.exit_code == 0
        assert "Issue Triage" in table_res.stdout

    with patch("repopilot.cli.fetch_triage_issues", new=AsyncMock(return_value=[])):
        empty_res = runner.invoke(cli_app, ["triage", "acme/repo"])
        assert empty_res.exit_code == 0
        assert "No matching open issues" in empty_res.stdout

    (tmp_path / "mod.py").write_text("def hello() -> int:\n    return 1\n", encoding="utf-8")
    with patch(
        "repopilot.cli.verify_patch",
        return_value=PatchVerificationResult(applied_cleanly=True, tests_passed=True, exit_code=0),
    ):
        diff_file = tmp_path / "fix.diff"
        diff_file.write_text("--- a/mod.py\n+++ b/mod.py\n", encoding="utf-8")
        ok_res = runner.invoke(cli_app, ["verify-patch", str(tmp_path), "--diff", str(diff_file)])
        assert ok_res.exit_code == 0

    with patch(
        "repopilot.cli.ingest_workspace",
        return_value=WorkspaceIngestResult(
            source=str(tmp_path),
            workspace_path=str(tmp_path),
            is_cloned=False,
            skipped_large_binaries=0,
            summary=RepoIndexSummary(
                repo_path=str(tmp_path),
                file_count=1,
                symbol_count=1,
                symbols=[],
            ),
        ),
    ):
        ing_res = runner.invoke(cli_app, ["clone-index", str(tmp_path)])
        assert ing_res.exit_code == 0
        assert "Ingested:" in ing_res.stdout

    with patch(
        "repopilot.mcp_server.fetch_triage_issues",
        new=AsyncMock(return_value=[sample_item]),
    ):
        triaged = asyncio.run(triage_github_issues("acme/repo", difficulty="beginner"))
        assert len(triaged) == 1

    with patch("repopilot.mcp_server.investigate_issue", new=AsyncMock(return_value=sample_report)):
        inv = asyncio.run(investigate_github_issue("acme/repo", 42))
        assert inv["issue"]["number"] == 42

    patched = generate_cst_patch(str(tmp_path / "mod.py"), "hello", "return 2\n")
    assert patched["syntax_valid"] is True
