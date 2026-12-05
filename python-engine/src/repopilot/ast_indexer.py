"""Native Python AST symbol & call-graph indexer."""

from __future__ import annotations

import ast
from pathlib import Path
from typing import Literal

from repopilot.models import SymbolRecord


def _format_arg(arg: ast.arg) -> str:
    if arg.annotation is not None:
        return f"{arg.arg}: {ast.unparse(arg.annotation)}"
    return arg.arg


def _format_signature(node: ast.FunctionDef | ast.AsyncFunctionDef) -> str:
    parts: list[str] = []
    args = node.args

    for idx, pos in enumerate(args.posonlyargs):
        parts.append(_format_arg(pos))
        if idx == len(args.posonlyargs) - 1:
            parts.append("/")

    regular_offset = len(args.args) - len(args.defaults)
    for idx, arg in enumerate(args.args):
        rendered = _format_arg(arg)
        default_idx = idx - regular_offset
        if default_idx >= 0:
            rendered = f"{rendered} = {ast.unparse(args.defaults[default_idx])}"
        parts.append(rendered)

    if args.vararg is not None:
        parts.append(f"*{_format_arg(args.vararg)}")
    elif args.kwonlyargs:
        parts.append("*")

    for idx, kw in enumerate(args.kwonlyargs):
        rendered = _format_arg(kw)
        kw_default = args.kw_defaults[idx]
        if kw_default is not None:
            rendered = f"{rendered} = {ast.unparse(kw_default)}"
        parts.append(rendered)

    if args.kwarg is not None:
        parts.append(f"**{_format_arg(args.kwarg)}")

    prefix = "async def" if isinstance(node, ast.AsyncFunctionDef) else "def"
    ret = f" -> {ast.unparse(node.returns)}" if node.returns is not None else ""
    decorators = [f"@{ast.unparse(d)}" for d in node.decorator_list]
    sig = f"{prefix} {node.name}({', '.join(parts)}){ret}"
    if decorators:
        return f"{' '.join(decorators)} {sig}"
    return sig


def _extract_call_name(call_node: ast.Call) -> str | None:
    func = call_node.func
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        try:
            return ast.unparse(func)
        except Exception:
            return func.attr
    return None


class _CallCollector(ast.NodeVisitor):
    """Collects outgoing call names within a single function or method body."""

    def __init__(self) -> None:
        self.calls: list[str] = []

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:  # noqa: N802
        return

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:  # noqa: N802
        return

    def visit_ClassDef(self, node: ast.ClassDef) -> None:  # noqa: N802
        return

    def visit_Call(self, node: ast.Call) -> None:  # noqa: N802
        name = _extract_call_name(node)
        if name and name not in self.calls:
            self.calls.append(name)
        self.generic_visit(node)


class _PythonSymbolVisitor(ast.NodeVisitor):
    """Tracks scope stacks (ClassName.method_name) and extracts SymbolRecord items."""

    def __init__(self, file_path: str) -> None:
        self.file_path = file_path
        self._scope_stack: list[tuple[str, bool]] = []  # (name, is_class)
        self.symbols: list[SymbolRecord] = []

    def _qualified(self, name: str) -> str:
        if not self._scope_stack:
            return name
        prefix = ".".join(item[0] for item in self._scope_stack)
        return f"{prefix}.{name}"

    def _collect_calls(self, body: list[ast.stmt]) -> list[str]:
        collector = _CallCollector()
        for stmt in body:
            collector.visit(stmt)
        return collector.calls

    def visit_ClassDef(self, node: ast.ClassDef) -> None:  # noqa: N802
        bases = [ast.unparse(b) for b in node.bases]
        base_str = f"({', '.join(bases)})" if bases else ""
        decorators = [f"@{ast.unparse(d)}" for d in node.decorator_list]
        sig = f"class {node.name}{base_str}"
        if decorators:
            sig = f"{' '.join(decorators)} {sig}"

        self.symbols.append(
            SymbolRecord(
                name=node.name,
                qualified_name=self._qualified(node.name),
                kind="class",
                language="python",
                file_path=self.file_path,
                start_line=node.lineno,
                end_line=node.end_lineno or node.lineno,
                signature=sig,
                calls=[],
            )
        )
        self._scope_stack.append((node.name, True))
        self.generic_visit(node)
        self._scope_stack.pop()

    def _visit_func(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        in_class = bool(self._scope_stack and self._scope_stack[-1][1])
        kind: Literal["function", "async_function", "method"]
        if in_class:
            kind = "method"
        elif isinstance(node, ast.AsyncFunctionDef):
            kind = "async_function"
        else:
            kind = "function"

        self.symbols.append(
            SymbolRecord(
                name=node.name,
                qualified_name=self._qualified(node.name),
                kind=kind,
                language="python",
                file_path=self.file_path,
                start_line=node.lineno,
                end_line=node.end_lineno or node.lineno,
                signature=_format_signature(node),
                calls=self._collect_calls(node.body),
            )
        )
        self._scope_stack.append((node.name, False))
        self.generic_visit(node)
        self._scope_stack.pop()

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:  # noqa: N802
        self._visit_func(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:  # noqa: N802
        self._visit_func(node)


def index_python_source(source: str, file_path: str) -> list[SymbolRecord]:
    """Parse Python source code into SymbolRecord items. Returns [] on SyntaxError."""
    try:
        tree = ast.parse(source, filename=file_path)
    except SyntaxError:
        return []
    visitor = _PythonSymbolVisitor(file_path=file_path)
    visitor.visit(tree)
    return visitor.symbols


def index_python_file(path: Path, display_path: str | None = None) -> list[SymbolRecord]:
    """Read and index a Python file, handling SyntaxError and UnicodeDecodeError gracefully."""
    try:
        source = path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        return []
    return index_python_source(source, display_path or path.as_posix())
