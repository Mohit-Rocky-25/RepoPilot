"""Tests for native Python AST indexer and GitHub SSRF validator."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from repopilot.ast_indexer import index_python_file, index_python_source
from repopilot.github_client import (
    GitHubClient,
    SSRFViolationError,
    parse_github_repo_url,
    validate_github_url,
)


def test_ast_indexer_extracts_classes_methods_async_and_calls(tmp_path: Path) -> None:
    src = tmp_path / "service.py"
    src.write_text(
        '''"""Auth service."""

def helper(token: str) -> bool:
    return bool(token.strip())


class AuthManager:
    @staticmethod
    def verify(user_id: int) -> str:
        ok = helper("abc")
        return str(user_id) if ok else ""

    async def refresh_session(self, session_id: str) -> None:
        self.verify(42)
''',
        encoding="utf-8",
    )

    symbols = index_python_file(src, display_path="service.py")
    by_qname = {s.qualified_name: s for s in symbols}

    assert "helper" in by_qname
    assert by_qname["helper"].kind == "function"
    assert "token: str" in by_qname["helper"].signature
    assert "token.strip" in by_qname["helper"].calls

    assert "AuthManager" in by_qname
    assert by_qname["AuthManager"].kind == "class"

    assert "AuthManager.verify" in by_qname
    verify_sym = by_qname["AuthManager.verify"]
    assert verify_sym.kind == "method"
    assert "@staticmethod" in verify_sym.signature
    assert "helper" in verify_sym.calls

    assert "AuthManager.refresh_session" in by_qname
    refresh_sym = by_qname["AuthManager.refresh_session"]
    assert refresh_sym.kind == "method"
    assert "async def refresh_session" in refresh_sym.signature
    assert "self.verify" in refresh_sym.calls


def test_ast_indexer_complex_signatures_and_nested_defs(tmp_path: Path) -> None:
    src = tmp_path / "complex_sigs.py"
    src.write_text(
        "async def complex_fn(\n"
        "    pos: int,\n"
        "    /,\n"
        "    reg: str = 'x',\n"
        "    *args: float,\n"
        "    kw_only: bool = True,\n"
        "    **kwargs: object,\n"
        ") -> dict[str, object]:\n"
        "    def inner() -> None:\n"
        "        inner_only_call()\n"
        "    class InnerCls:\n"
        "        pass\n"
        "    outer_call()\n"
        "    return {}\n",
        encoding="utf-8",
    )
    syms = index_python_file(src, display_path="complex_sigs.py")
    by_name = {s.qualified_name: s for s in syms}
    assert "complex_fn" in by_name
    fn = by_name["complex_fn"]
    assert fn.kind == "async_function"
    assert "/" in fn.signature
    assert "*args: float" in fn.signature
    assert "kw_only: bool = True" in fn.signature
    assert "**kwargs: object" in fn.signature
    assert "outer_call" in fn.calls
    assert "inner_only_call" not in fn.calls
    assert "complex_fn.inner" in by_name
    assert "complex_fn.InnerCls" in by_name


def test_ast_indexer_handles_syntax_and_encoding_errors(tmp_path: Path) -> None:
    broken = tmp_path / "broken.py"
    broken.write_text("def broken(:\n  pass\n", encoding="utf-8")
    assert index_python_file(broken) == []
    assert index_python_source("class Invalid(:\n", "invalid.py") == []

    binary = tmp_path / "binary.py"
    binary.write_bytes(b"\xff\xfe\x00\x00invalid-utf8")
    assert index_python_file(binary) == []


def test_github_ssrf_validation() -> None:
    assert validate_github_url("https://github.com/vercel/swr") == "https://github.com/vercel/swr"
    assert parse_github_repo_url("https://github.com/pallets/flask.git") == ("pallets", "flask")

    for bad in [
        "http://github.com/vercel/swr",
        "file:///etc/passwd",
        "https://localhost:8000/test",
        "https://127.0.0.1/api",
        "https://169.254.169.254/latest/meta-data",
        "https://evil.com/vercel/swr",
        "",
    ]:
        with pytest.raises(SSRFViolationError):
            validate_github_url(bad)


@pytest.mark.anyio
async def test_github_client_resolves_tree_and_blob() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/repos/vercel/swr"):
            return httpx.Response(200, json={"default_branch": "main"})
        if url.endswith("/repos/vercel/swr/commits/main"):
            return httpx.Response(
                200,
                json={"sha": "abc1234", "commit": {"tree": {"sha": "tree999"}}},
            )
        if "/git/trees/tree999" in url:
            return httpx.Response(
                200,
                json={
                    "truncated": True,
                    "tree": [
                        {
                            "path": "src/index.ts",
                            "mode": "100644",
                            "type": "blob",
                            "sha": "b1",
                            "size": 42,
                        }
                    ],
                },
            )
        if "/contents/src/index.ts" in url:
            return httpx.Response(
                200,
                json={"encoding": "base64", "content": "Y29uc29sZS5sb2coMSk="},
            )
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    client = GitHubClient(token="ghp_testtoken", transport=transport)
    tree_res = await client.fetch_recursive_tree("https://github.com/vercel/swr")

    assert tree_res.commit_sha == "abc1234"
    assert tree_res.truncated is True
    assert len(tree_res.entries) == 1
    assert tree_res.entries[0].path == "src/index.ts"

    blob = await client.fetch_raw_blob("vercel", "swr", "abc1234", "src/index.ts")
    assert blob == "console.log(1)"
