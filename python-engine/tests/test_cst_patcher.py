"""Tests for LibCST surgical function patching and syntax validation."""

from __future__ import annotations

from pathlib import Path

from repopilot.cst_patcher import patch_function_in_file, patch_function_source


def test_cst_patcher_preserves_comments_and_docstrings(tmp_path: Path) -> None:
    target = tmp_path / "calc.py"
    target.write_text(
        "# Module header comment\n"
        "def divide(a: float, b: float) -> float:\n"
        '    """Divide a by b safely."""\n'
        "    # Inline comment\n"
        "    return a / b\n\n"
        "def untouched() -> int:\n"
        "    return 42\n",
        encoding="utf-8",
    )

    guard_result = patch_function_in_file(
        target,
        target_func="divide",
        replacement_code="if b == 0:\n    raise ValueError('b cannot be zero')\n",
        mode="guard",
    )
    assert guard_result.syntax_valid is True
    assert guard_result.error is None
    assert "-# Module header comment" not in guard_result.unified_diff
    assert " # Module header comment" in guard_result.unified_diff
    assert "+    if b == 0:" in guard_result.unified_diff
    assert (
        '"""Divide a by b safely."""' in guard_result.unified_diff
        or "Divide a by b safely" in target.read_text(encoding="utf-8")
    )

    replace_result = patch_function_in_file(
        target,
        target_func="divide",
        replacement_code="return 0.0 if b == 0 else a / b\n",
        mode="replace",
    )
    assert replace_result.syntax_valid is True
    assert "+    return 0.0 if b == 0 else a / b" in replace_result.unified_diff


def test_cst_patcher_rejects_missing_func_and_syntax_errors() -> None:
    src = "def foo(x: int) -> int:\n    return x + 1\n"

    missing = patch_function_source(
        src,
        file_path="mod.py",
        target_func="bar",
        replacement_code="return 1\n",
    )
    assert missing.syntax_valid is False
    assert missing.error is not None and "not found" in missing.error

    invalid = patch_function_source(
        src,
        file_path="mod.py",
        target_func="foo",
        replacement_code="return ((\n",
    )
    assert invalid.syntax_valid is False
    assert invalid.error is not None

    one_liner = patch_function_source(
        "def single(x: int) -> int: return x\n",
        file_path="one.py",
        target_func="single",
        replacement_code="def single(x: int) -> int:\n    return x * 2\n",
    )
    assert one_liner.syntax_valid is True
    assert "+    return x * 2" in one_liner.unified_diff

    missing_file = patch_function_in_file(
        "nonexistent_file_12345.py",
        target_func="foo",
        replacement_code="return 1\n",
    )
    assert missing_file.syntax_valid is False
    assert missing_file.error is not None
