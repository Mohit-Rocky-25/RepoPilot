"""Deterministic SQLite FTS5 full-text & symbol search engine with BM25 ranking."""

from __future__ import annotations

import os
import re
import sqlite3
from pathlib import Path

from repopilot.models import SearchHit, SymbolRecord
from repopilot.polyglot_indexer import EXTENSION_TO_LANGUAGE, IGNORED_DIRS, index_file


def _sanitize_fts_query(query: str) -> str:
    """Convert arbitrary user query text into a safe FTS5 match expression."""
    tokens = re.findall(r"[A-Za-z0-9_]+", query)
    if not tokens:
        return ""
    return " ".join(f'"{t}"*' for t in tokens)


class RepoSearchEngine:
    """SQLite FTS5 search engine over indexed symbols and source lines."""

    def __init__(self, db_path: str | Path = ":memory:") -> None:
        self._conn = sqlite3.connect(str(db_path))
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        self._conn.execute(
            """
            CREATE VIRTUAL TABLE IF NOT EXISTS code_fts USING fts5(
                file_path,
                symbol_name,
                language,
                line_number UNINDEXED,
                signature,
                content,
                tokenize = 'porter unicode61'
            )
            """
        )
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()

    def index_symbols(self, symbols: list[SymbolRecord], repo_root: Path | None = None) -> int:
        """Insert symbols and their source snippets into the FTS5 index."""
        rows: list[tuple[str, str, str, int, str, str]] = []
        file_cache: dict[str, list[str]] = {}

        for sym in symbols:
            snippet_text = sym.signature
            if repo_root is not None:
                full = repo_root / sym.file_path
                if sym.file_path not in file_cache:
                    try:
                        file_cache[sym.file_path] = full.read_text(encoding="utf-8").splitlines()
                    except (OSError, UnicodeDecodeError):
                        file_cache[sym.file_path] = []
                lines = file_cache[sym.file_path]
                if lines:
                    start_idx = max(0, sym.start_line - 1)
                    end_idx = min(len(lines), sym.end_line)
                    snippet_text = "\n".join(lines[start_idx:end_idx])

            rows.append(
                (
                    sym.file_path,
                    sym.qualified_name,
                    sym.language,
                    sym.start_line,
                    sym.signature,
                    snippet_text,
                )
            )

        self._conn.executemany(
            """
            INSERT INTO code_fts (file_path, symbol_name, language, line_number, signature, content)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            rows,
        )
        self._conn.commit()
        return len(rows)

    def index_repository(self, repo_path: str | Path) -> int:
        """Walk a repository directory, index all supported files, and store them in FTS5."""
        root = Path(repo_path).resolve()
        all_symbols: list[SymbolRecord] = []
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = sorted(d for d in dirnames if d not in IGNORED_DIRS)
            for fname in sorted(filenames):
                fpath = Path(dirpath) / fname
                if fpath.suffix.lower() not in EXTENSION_TO_LANGUAGE:
                    continue
                rel = fpath.relative_to(root).as_posix()
                all_symbols.extend(index_file(fpath, display_path=rel))

        return self.index_symbols(all_symbols, repo_root=root)

    def search(
        self,
        query: str,
        *,
        language: str | None = None,
        path_prefix: str | None = None,
        limit: int = 20,
    ) -> list[SearchHit]:
        """Run a deterministic BM25-ranked query with optional language and path filters."""
        fts_expr = _sanitize_fts_query(query)
        if not fts_expr:
            return []

        sql = """
            SELECT
                file_path,
                symbol_name,
                line_number,
                signature,
                snippet(code_fts, 5, '', '', '...', 24) AS matched_snippet,
                bm25(code_fts) AS rank_score
            FROM code_fts
            WHERE code_fts MATCH ?
        """
        params: list[object] = [fts_expr]

        if language:
            sql += " AND language = ?"
            params.append(language.lower())

        if path_prefix:
            sql += " AND file_path LIKE ?"
            params.append(f"{path_prefix}%")

        sql += " ORDER BY rank_score ASC, file_path ASC, line_number ASC LIMIT ?"
        params.append(limit)

        cursor = self._conn.execute(sql, params)
        hits: list[SearchHit] = []
        for row in cursor.fetchall():
            raw_rank = float(row["rank_score"])
            # SQLite bm25() returns negative values where lower is better; invert for positive score
            score = round(-raw_rank, 6) if raw_rank < 0 else round(1.0 / (1.0 + raw_rank), 6)
            snippet_val = str(row["matched_snippet"] or row["signature"] or "").strip()
            hits.append(
                SearchHit(
                    file_path=str(row["file_path"]),
                    symbol_name=str(row["symbol_name"]),
                    line_number=int(row["line_number"]),
                    snippet=snippet_val,
                    score=score,
                )
            )
        return hits
