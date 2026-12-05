"""Tests for polyglot Tree-sitter + Python AST repository indexing."""

from __future__ import annotations

from pathlib import Path

from repopilot.polyglot_indexer import index_directory, index_file


def test_polyglot_indexes_python_ts_js_go_rust_and_java(tmp_path: Path) -> None:
    (tmp_path / "app.py").write_text(
        "class Engine:\n    def run(self) -> int:\n        return 1\n",
        encoding="utf-8",
    )
    (tmp_path / "client.ts").write_text(
        "export interface Config { url: string; }\n"
        "export class ApiClient {\n"
        "  fetchData(): void { console.log('ok'); }\n"
        "}\n"
        "export function initApp(): void { console.log('init'); }\n",
        encoding="utf-8",
    )
    (tmp_path / "server.go").write_text(
        "package main\n"
        "type Handler struct{}\n"
        "func StartServer() {\n"
        "  println(\"ok\")\n"
        "}\n",
        encoding="utf-8",
    )
    (tmp_path / "lib.rs").write_text(
        "struct Worker {}\n"
        "pub fn execute_job() -> i32 { 42 }\n",
        encoding="utf-8",
    )
    (tmp_path / "Main.java").write_text(
        "public class Main {\n"
        "  public static void runMain() { System.out.println(1); }\n"
        "}\n",
        encoding="utf-8",
    )
    # Ignored directory must be skipped
    nm = tmp_path / "node_modules"
    nm.mkdir()
    (nm / "ignored.js").write_text("function shouldSkip() {}", encoding="utf-8")

    summary = index_directory(tmp_path)

    assert summary.file_count == 5
    assert summary.languages["python"] == 1
    assert summary.languages["typescript"] == 1
    assert summary.languages["go"] == 1
    assert summary.languages["rust"] == 1
    assert summary.languages["java"] == 1

    names = {s.qualified_name for s in summary.symbols}
    assert "Engine.run" in names
    assert "Config" in names
    assert "ApiClient.fetchData" in names
    assert "initApp" in names
    assert "StartServer" in names
    assert "execute_job" in names
    assert "Main.runMain" in names
    assert "shouldSkip" not in names


def test_polyglot_handles_unsupported_and_missing_files(tmp_path: Path) -> None:
    txt = tmp_path / "notes.txt"
    txt.write_text("plain text", encoding="utf-8")
    assert index_file(txt) == []
    assert index_file(tmp_path / "missing.ts") == []
