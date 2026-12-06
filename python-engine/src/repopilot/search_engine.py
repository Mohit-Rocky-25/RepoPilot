"""Hybrid SQLite FTS5 + Local Vector Embedding Search Engine with RRF."""

from __future__ import annotations

import array
import hashlib
import math
import os
import re
import sqlite3
from pathlib import Path

from repopilot.models import HybridSearchResponse, SearchHit, SymbolRecord
from repopilot.polyglot_indexer import EXTENSION_TO_LANGUAGE, IGNORED_DIRS, index_file

_VECTOR_DIM = 128


def _sanitize_fts_query(query: str) -> str:
    """Convert arbitrary user query text into a safe FTS5 match expression."""
    tokens = re.findall(r"[A-Za-z0-9_]+", query)
    if not tokens:
        return ""
    return " ".join(f'"{t}"*' for t in tokens)


def _split_identifier_tokens(text: str) -> list[str]:
    """Split camelCase and snake_case identifiers plus character trigrams for vectorization."""
    raw_words = re.findall(r"[A-Za-z0-9_]+", text)
    features: list[str] = []
    for word in raw_words:
        parts = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", word).replace("_", " ").lower().split()
        for part in parts:
            if len(part) >= 2:
                features.append(part)
            for i in range(max(0, len(part) - 2)):
                features.append(part[i : i + 3])
    return features


def _compute_deterministic_embedding(text: str) -> list[float]:
    """Compute an L2-normalized 128-dim feature-hashed embedding with zero network calls."""
    vec = [0.0] * _VECTOR_DIM
    features = _split_identifier_tokens(text)
    if not features:
        return vec
    for feat in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=4).digest()
        idx = int.from_bytes(digest, "little") % _VECTOR_DIM
        vec[idx] += 1.0
    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0.0:
        vec = [v / norm for v in vec]
    return vec


def _pack_vector(vec: list[float]) -> bytes:
    arr = array.array("f", vec)
    return arr.tobytes()


def _unpack_vector(blob: bytes) -> list[float]:
    arr = array.array("f")
    arr.frombytes(blob)
    return list(arr)


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    return sum(x * y for x, y in zip(a, b, strict=True))


class RepoSearchEngine:
    """SQLite FTS5 + dense vector search engine supporting BM25 and Reciprocal Rank Fusion."""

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
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS code_vectors (
                doc_rowid INTEGER PRIMARY KEY,
                file_path TEXT NOT NULL,
                symbol_name TEXT NOT NULL,
                language TEXT NOT NULL,
                line_number INTEGER NOT NULL,
                signature TEXT NOT NULL,
                embedding BLOB NOT NULL
            )
            """
        )
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()

    def index_symbols(self, symbols: list[SymbolRecord], repo_root: Path | None = None) -> int:
        """Insert symbols, source snippets, and dense vectors into SQLite."""
        file_cache: dict[str, list[str]] = {}
        inserted = 0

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

            cursor = self._conn.execute(
                """
                INSERT INTO code_fts (
                    file_path, symbol_name, language, line_number, signature, content
                )
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    sym.file_path,
                    sym.qualified_name,
                    sym.language,
                    sym.start_line,
                    sym.signature,
                    snippet_text,
                ),
            )
            rowid = cursor.lastrowid
            if rowid is not None:
                embed_text = (
                    f"{sym.file_path} {sym.qualified_name} "
                    f"{sym.signature}\n{snippet_text[:800]}"
                )
                vec_blob = _pack_vector(_compute_deterministic_embedding(embed_text))
                self._conn.execute(
                    """
                    INSERT OR REPLACE INTO code_vectors (
                        doc_rowid, file_path, symbol_name, language,
                        line_number, signature, embedding
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        rowid,
                        sym.file_path,
                        sym.qualified_name,
                        sym.language,
                        sym.start_line,
                        sym.signature,
                        vec_blob,
                    ),
                )
            inserted += 1

        self._conn.commit()
        return inserted

    def index_repository(self, repo_path: str | Path) -> int:
        """Walk a repository directory and store symbols in FTS5 + vectors."""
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
                rowid,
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
            score = round(-raw_rank, 6) if raw_rank < 0 else round(1.0 / (1.0 + raw_rank), 6)
            snippet_val = str(row["matched_snippet"] or row["signature"] or "").strip()
            hits.append(
                SearchHit(
                    file_path=str(row["file_path"]),
                    symbol_name=str(row["symbol_name"]),
                    line_number=int(row["line_number"]),
                    snippet=snippet_val,
                    score=score,
                    fts_score=score,
                )
            )
        return hits

    def hybrid_search(
        self,
        query: str,
        *,
        language: str | None = None,
        path_prefix: str | None = None,
        top_k: int = 10,
        rrf_k: int = 60,
    ) -> HybridSearchResponse:
        """Combine FTS5 BM25 sparse ranking and dense vector cosine similarity via RRF."""
        if not query.strip():
            return HybridSearchResponse(search_mode="hybrid_rrf", hits=[])

        fts_hits = self.search(
            query, language=language, path_prefix=path_prefix, limit=max(top_k * 3, 30)
        )

        # Dense vector scan
        q_vec = _compute_deterministic_embedding(query)
        vec_sql = (
            "SELECT file_path, symbol_name, language, line_number, signature, embedding "
            "FROM code_vectors WHERE 1=1"
        )
        vec_params: list[object] = []
        if language:
            vec_sql += " AND language = ?"
            vec_params.append(language.lower())
        if path_prefix:
            vec_sql += " AND file_path LIKE ?"
            vec_params.append(f"{path_prefix}%")

        vec_rows = self._conn.execute(vec_sql, vec_params).fetchall()
        vec_scored: list[tuple[float, str, str, int, str]] = []
        for row in vec_rows:
            sim = _cosine_similarity(q_vec, _unpack_vector(bytes(row["embedding"])))
            if sim > 0.0:
                vec_scored.append(
                    (
                        sim,
                        str(row["file_path"]),
                        str(row["symbol_name"]),
                        int(row["line_number"]),
                        str(row["signature"]),
                    )
                )
        vec_scored.sort(key=lambda item: (-item[0], item[1], item[3]))
        vec_top = vec_scored[: max(top_k * 3, 30)]

        if not vec_top:
            return HybridSearchResponse(search_mode="fts5_only", hits=fts_hits[:top_k])

        merged: dict[tuple[str, str, int], dict[str, object]] = {}
        for rank_idx, hit in enumerate(fts_hits, start=1):
            key = (hit.file_path, hit.symbol_name, hit.line_number)
            merged[key] = {
                "file_path": hit.file_path,
                "symbol_name": hit.symbol_name,
                "line_number": hit.line_number,
                "snippet": hit.snippet,
                "fts_score": hit.score,
                "vector_score": 0.0,
                "rrf": 1.0 / (rrf_k + rank_idx),
            }

        for rank_idx, (sim, fpath, sym_name, line_no, sig) in enumerate(vec_top, start=1):
            key = (fpath, sym_name, line_no)
            rrf_vec = 1.0 / (rrf_k + rank_idx)
            if key in merged:
                merged[key]["vector_score"] = round(sim, 6)
                merged[key]["rrf"] = float(merged[key]["rrf"]) + rrf_vec  # type: ignore[arg-type]
            else:
                merged[key] = {
                    "file_path": fpath,
                    "symbol_name": sym_name,
                    "line_number": line_no,
                    "snippet": sig,
                    "fts_score": 0.0,
                    "vector_score": round(sim, 6),
                    "rrf": rrf_vec,
                }

        ranked = sorted(
            merged.values(),
            key=lambda entry: (
                -float(entry["rrf"]),  # type: ignore[arg-type]
                str(entry["file_path"]),
                int(entry["line_number"]),  # type: ignore[call-overload]
            ),
        )[:top_k]

        final_hits = [
            SearchHit(
                file_path=str(entry["file_path"]),
                symbol_name=str(entry["symbol_name"]),
                line_number=int(entry["line_number"]),  # type: ignore[call-overload]
                snippet=str(entry["snippet"]),
                score=round(float(entry["rrf"]), 6),  # type: ignore[arg-type]
                fts_score=float(entry["fts_score"]),  # type: ignore[arg-type]
                vector_score=float(entry["vector_score"]),  # type: ignore[arg-type]
            )
            for entry in ranked
        ]
        return HybridSearchResponse(search_mode="hybrid_rrf", hits=final_hits)
