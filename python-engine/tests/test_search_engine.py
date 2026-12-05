"""Tests for SQLite FTS5 BM25 search engine."""

from __future__ import annotations

from pathlib import Path

from repopilot.search_engine import RepoSearchEngine


def test_sqlite_fts5_search_ranking_and_filters(tmp_path: Path) -> None:
    (tmp_path / "auth.py").write_text(
        "def authenticate_user(username: str, password: str) -> bool:\n"
        "    if not username:\n"
        "        return False\n"
        "    return password == 'secret'\n",
        encoding="utf-8",
    )
    (tmp_path / "billing.ts").write_text(
        "export function calculateInvoiceTotal(amount: number): number {\n"
        "  return amount * 1.1;\n"
        "}\n",
        encoding="utf-8",
    )

    engine = RepoSearchEngine()
    try:
        indexed_count = engine.index_repository(tmp_path)
        assert indexed_count == 2

        auth_hits = engine.search("authenticate_user")
        assert len(auth_hits) == 1
        assert auth_hits[0].file_path == "auth.py"
        assert auth_hits[0].symbol_name == "authenticate_user"
        assert auth_hits[0].score > 0

        ts_hits = engine.search("calculateInvoiceTotal", language="typescript")
        assert len(ts_hits) == 1
        assert ts_hits[0].file_path == "billing.ts"

        # Language filter excludes Python file
        assert engine.search("authenticate_user", language="typescript") == []
        # Path prefix filter
        assert len(engine.search("calculateInvoiceTotal", path_prefix="billing")) == 1
        assert engine.search("calculateInvoiceTotal", path_prefix="auth") == []
        # Empty query
        assert engine.search("   ") == []
    finally:
        engine.close()
