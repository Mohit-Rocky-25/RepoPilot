"""Surgical LibCST transformer for comment-preserving function patching and diffing."""

from __future__ import annotations

import difflib
from pathlib import Path

import libcst as cst

from repopilot.models import PatchResult


def _build_body_statements(replacement_code: str) -> list[cst.BaseStatement]:
    """Parse replacement Python code into a list of LibCST statements."""
    parsed = cst.parse_module(replacement_code.strip() + "\n")
    if len(parsed.body) == 1 and isinstance(parsed.body[0], cst.FunctionDef):
        fn_body = parsed.body[0].body
        if isinstance(fn_body, cst.IndentedBlock):
            return list(fn_body.body)
        if isinstance(fn_body, cst.SimpleStatementSuite):
            return [cst.SimpleStatementLine(body=list(fn_body.body))]
    return list(parsed.body)


def _is_docstring_stmt(stmt: cst.BaseStatement) -> bool:
    if not isinstance(stmt, cst.SimpleStatementLine) or len(stmt.body) != 1:
        return False
    expr = stmt.body[0]
    return isinstance(expr, cst.Expr) and isinstance(
        expr.value, (cst.SimpleString, cst.ConcatenatedString)
    )


class _FunctionPatchTransformer(cst.CSTTransformer):
    """Replaces a target function's body or prepends a guard clause while preserving docstrings.

    Supports both qualified targets (e.g. "ClassName.method") and unambiguous unqualified names.
    """

    def __init__(
        self,
        target_func: str,
        new_statements: list[cst.BaseStatement],
        *,
        mode: str = "replace",
    ) -> None:
        self.target_func = target_func.strip()
        self.is_qualified = "." in self.target_func
        self.new_statements = new_statements
        self.mode = mode
        self._class_stack: list[str] = []
        self.matched = False
        self.matched_targets: list[str] = []

    def visit_ClassDef(self, node: cst.ClassDef) -> bool:  # noqa: N802
        self._class_stack.append(node.name.value)
        return True

    def leave_ClassDef(  # noqa: N802
        self, _original_node: cst.ClassDef, updated_node: cst.ClassDef
    ) -> cst.ClassDef:
        if self._class_stack:
            self._class_stack.pop()
        return updated_node

    def leave_FunctionDef(  # noqa: N802
        self, original_node: cst.FunctionDef, updated_node: cst.FunctionDef
    ) -> cst.FunctionDef:
        qualified_name = ".".join([*self._class_stack, original_node.name.value])
        is_match = (
            qualified_name == self.target_func
            if self.is_qualified
            else original_node.name.value == self.target_func
        )
        if not is_match:
            return updated_node

        self.matched = True
        self.matched_targets.append(qualified_name)
        body = updated_node.body
        existing_stmts: list[cst.BaseStatement]
        if isinstance(body, cst.IndentedBlock):
            existing_stmts = list(body.body)
        elif isinstance(body, cst.SimpleStatementSuite):
            existing_stmts = [cst.SimpleStatementLine(body=list(body.body))]
        else:
            existing_stmts = []

        preserved_docstring: list[cst.BaseStatement] = []
        body_tail = existing_stmts
        if existing_stmts and _is_docstring_stmt(existing_stmts[0]):
            preserved_docstring = [existing_stmts[0]]
            body_tail = existing_stmts[1:]

        if self.mode == "guard":
            combined = [*preserved_docstring, *self.new_statements, *body_tail]
        else:
            combined = [*preserved_docstring, *self.new_statements]

        if isinstance(body, cst.IndentedBlock):
            new_body: cst.BaseSuite = body.with_changes(body=combined)
        else:
            new_body = cst.IndentedBlock(body=combined)
        return updated_node.with_changes(body=new_body)


def patch_function_source(
    original_source: str,
    *,
    file_path: str,
    target_func: str,
    replacement_code: str,
    mode: str = "replace",
) -> PatchResult:
    """Surgically patch a Python function using LibCST and gate with compile()."""
    try:
        module = cst.parse_module(original_source)
        new_stmts = _build_body_statements(replacement_code)
    except cst.ParserSyntaxError as exc:
        return PatchResult(
            file_path=file_path,
            unified_diff="",
            syntax_valid=False,
            error=f"LibCST parse error: {exc}",
        )

    transformer = _FunctionPatchTransformer(target_func, new_stmts, mode=mode)
    modified_module = module.visit(transformer)

    if not transformer.matched:
        return PatchResult(
            file_path=file_path,
            unified_diff="",
            syntax_valid=False,
            error=f"Function '{target_func}' not found in '{file_path}'.",
        )

    if not transformer.is_qualified and len(transformer.matched_targets) > 1:
        candidates = ", ".join(transformer.matched_targets)
        return PatchResult(
            file_path=file_path,
            unified_diff="",
            syntax_valid=False,
            error=(
                f"Ambiguous target '{target_func}' matched multiple definitions "
                f"({candidates}). Pass a qualified name such as Class.method."
            ),
        )

    modified_source = modified_module.code
    try:
        compile(modified_source, file_path, "exec")
    except SyntaxError as exc:
        return PatchResult(
            file_path=file_path,
            unified_diff="",
            syntax_valid=False,
            error=f"Syntax validation failed: {exc}",
        )

    diff_lines = difflib.unified_diff(
        original_source.splitlines(keepends=True),
        modified_source.splitlines(keepends=True),
        fromfile=f"a/{file_path}",
        tofile=f"b/{file_path}",
    )
    return PatchResult(
        file_path=file_path,
        unified_diff="".join(diff_lines),
        syntax_valid=True,
        error=None,
    )


def patch_function_in_file(
    file_path: str | Path,
    *,
    target_func: str,
    replacement_code: str,
    mode: str = "replace",
) -> PatchResult:
    """Read a Python file from disk and generate a LibCST unified diff."""
    path = Path(file_path)
    try:
        original_source = path.read_text(encoding="utf-8")
    except OSError as exc:
        return PatchResult(
            file_path=str(file_path),
            unified_diff="",
            syntax_valid=False,
            error=f"Failed to read file: {exc}",
        )
    return patch_function_source(
        original_source,
        file_path=path.as_posix(),
        target_func=target_func,
        replacement_code=replacement_code,
        mode=mode,
    )
