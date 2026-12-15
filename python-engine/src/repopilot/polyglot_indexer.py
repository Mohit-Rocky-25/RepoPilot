"""Polyglot Tree-sitter + Python AST repository indexer."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Literal

from tree_sitter import Parser
from tree_sitter_language_pack import SupportedLanguage, get_language

from repopilot.ast_indexer import index_python_source
from repopilot.models import RepoIndexSummary, SymbolRecord

EXTENSION_TO_LANGUAGE: dict[str, str] = {
    ".py": "python",
    ".ts": "typescript",
    ".tsx": "tsx",
    ".js": "javascript",
    ".jsx": "javascript",
    ".go": "go",
    ".rs": "rust",
    ".java": "java",
}

IGNORED_DIRS: frozenset[str] = frozenset(
    {
        ".git",
        ".hg",
        ".svn",
        "node_modules",
        ".next",
        "dist",
        "build",
        "target",
        "venv",
        ".venv",
        "__pycache__",
        ".mypy_cache",
        ".pytest_cache",
        ".ruff_cache",
        "coverage",
    }
)


def _node_text(node: Any, source_bytes: bytes) -> str:
    return source_bytes[node.start_byte : node.end_byte].decode("utf-8", errors="replace")


def _first_line(text: str) -> str:
    line = text.splitlines()[0] if text else ""
    return line.strip()[:200]


def _find_child_by_field(node: Any, field_name: str) -> Any | None:
    return node.child_by_field_name(field_name)


def _find_first_identifier(node: Any, source_bytes: bytes) -> str | None:
    ident_types = {
        "identifier",
        "type_identifier",
        "property_identifier",
        "field_identifier",
    }
    if node.type in ident_types:
        return _node_text(node, source_bytes)
    for child in node.children:
        if child.type in ident_types:
            return _node_text(child, source_bytes)
    return None


def _extract_ts_calls(node: Any, source_bytes: bytes) -> list[str]:
    calls: list[str] = []
    call_types = {"call_expression", "method_invocation", "macro_invocation"}

    def walk(curr: Any) -> None:
        if curr.type in call_types:
            target = curr.child_by_field_name("function") or curr.child_by_field_name("name")
            if target is None and curr.children:
                target = curr.children[0]
            if target is not None:
                name = _node_text(target, source_bytes).strip()
                if name and name not in calls:
                    calls.append(name[:120])
        for child in curr.children:
            walk(child)

    walk(node)
    return calls


def _extract_treesitter_symbols(
    source: str,
    file_path: str,
    lang: SupportedLanguage,
    display_lang: str,
) -> list[SymbolRecord]:
    parser = Parser(get_language(lang))
    source_bytes = source.encode("utf-8", errors="replace")
    tree = parser.parse(source_bytes)
    symbols: list[SymbolRecord] = []

    class_types = {
        "class_declaration",
        "class_definition",
        "struct_item",
        "impl_item",
        "type_spec",
    }
    interface_types = {"interface_declaration", "trait_item"}
    method_types = {"method_definition", "method_declaration"}
    func_types = {
        "function_declaration",
        "function_definition",
        "function_item",
        "arrow_function",
    }

    def visit(node: Any, scope: list[str]) -> None:
        ntype = node.type
        start_line = int(node.start_point[0]) + 1
        end_line = max(start_line, int(node.end_point[0]) + 1)

        if ntype in interface_types:
            name_node = _find_child_by_field(node, "name")
            name = (
                _node_text(name_node, source_bytes)
                if name_node is not None
                else _find_first_identifier(node, source_bytes)
            )
            if name:
                qname = ".".join([*scope, name]) if scope else name
                symbols.append(
                    SymbolRecord(
                        name=name,
                        qualified_name=qname,
                        kind="interface",
                        language=display_lang,
                        file_path=file_path,
                        start_line=start_line,
                        end_line=end_line,
                        signature=_first_line(_node_text(node, source_bytes)),
                        calls=[],
                    )
                )
                for child in node.children:
                    visit(child, [*scope, name])
                return

        if ntype in class_types:
            name_node = _find_child_by_field(node, "name") or _find_child_by_field(node, "type")
            name = (
                _node_text(name_node, source_bytes)
                if name_node is not None
                else _find_first_identifier(node, source_bytes)
            )
            if name:
                # In Go type_spec, only treat struct/interface definitions as class/interface
                if ntype == "type_spec":
                    type_node = _find_child_by_field(node, "type")
                    kind_str: Literal["class", "interface"] = (
                        "interface"
                        if type_node is not None and type_node.type == "interface_type"
                        else "class"
                    )
                else:
                    kind_str = "class"
                qname = ".".join([*scope, name]) if scope else name
                symbols.append(
                    SymbolRecord(
                        name=name,
                        qualified_name=qname,
                        kind=kind_str,
                        language=display_lang,
                        file_path=file_path,
                        start_line=start_line,
                        end_line=end_line,
                        signature=_first_line(_node_text(node, source_bytes)),
                        calls=[],
                    )
                )
                for child in node.children:
                    visit(child, [*scope, name])
                return

        if ntype in method_types or ntype in func_types:
            name_node = _find_child_by_field(node, "name")
            name = _node_text(name_node, source_bytes) if name_node is not None else None
            # Handle JS/TS `const foo = (...) => ...`
            if (
                not name
                and ntype == "arrow_function"
                and node.parent is not None
                and node.parent.type == "variable_declarator"
            ):
                    var_name = _find_child_by_field(node.parent, "name")
                    if var_name is not None:
                        name = _node_text(var_name, source_bytes)
            if name:
                in_scope = bool(scope) or ntype in method_types
                sym_kind: Literal["method", "function"] = "method" if in_scope else "function"
                qname = ".".join([*scope, name]) if scope else name
                symbols.append(
                    SymbolRecord(
                        name=name,
                        qualified_name=qname,
                        kind=sym_kind,
                        language=display_lang,
                        file_path=file_path,
                        start_line=start_line,
                        end_line=end_line,
                        signature=_first_line(_node_text(node, source_bytes)),
                        calls=_extract_ts_calls(node, source_bytes),
                    )
                )
                for child in node.children:
                    visit(child, [*scope, name])
                return

        for child in node.children:
            visit(child, scope)

    visit(tree.root_node, [])
    return symbols


def index_source(source: str, file_path: str) -> list[SymbolRecord]:
    """Index source code for any supported language based on file extension."""
    ext = Path(file_path).suffix.lower()
    lang = EXTENSION_TO_LANGUAGE.get(ext)
    if lang is None:
        return []
    if lang == "python":
        return index_python_source(source, file_path)
    ts_lang: SupportedLanguage = lang  # type: ignore[assignment]
    return _extract_treesitter_symbols(source, file_path, ts_lang, lang)


def index_file(path: Path, display_path: str | None = None) -> list[SymbolRecord]:
    """Read and index a single source file safely."""
    ext = path.suffix.lower()
    if ext not in EXTENSION_TO_LANGUAGE:
        return []
    try:
        source = path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        return []
    return index_source(source, display_path or path.as_posix())


def index_directory(repo_path: str | Path) -> RepoIndexSummary:
    """Recursively index all supported source files in a repository directory."""
    root = Path(repo_path).resolve()
    symbols: list[SymbolRecord] = []
    languages: dict[str, int] = {}
    file_count = 0

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in IGNORED_DIRS)
        for fname in sorted(filenames):
            fpath = Path(dirpath) / fname
            ext = fpath.suffix.lower()
            lang = EXTENSION_TO_LANGUAGE.get(ext)
            if lang is None:
                continue
            rel = fpath.relative_to(root).as_posix()
            file_syms = index_file(fpath, display_path=rel)
            file_count += 1
            languages[lang] = languages.get(lang, 0) + 1
            symbols.extend(file_syms)

    return RepoIndexSummary(
        repo_path=str(root),
        file_count=file_count,
        symbol_count=len(symbols),
        languages=languages,
        symbols=symbols,
    )
