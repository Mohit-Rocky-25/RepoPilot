"""Deterministic Python & Node/V8 stack trace parser and innermost-symbol mapper."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from repopilot.models import MappedFrame, SymbolRecord

PYTHON_FRAME_RE = re.compile(r'^\s*File\s+"([^"]+)",\s+line\s+(\d+)(?:,\s+in\s+(\S+))?')
V8_NAMED_FRAME_RE = re.compile(r"^\s*at\s+([^\s(]+)\s+\((.+):(\d+):(\d+)\)")
V8_ANON_FRAME_RE = re.compile(r"^\s*at\s+([^()\s]+):(\d+):(\d+)")

VENDOR_MARKERS: tuple[str, ...] = (
    "site-packages",
    "dist-packages",
    "lib/python",
    "node_modules",
    "node:internal",
    "<frozen ",
)


@dataclass(frozen=True)
class RawStackFrame:
    """Intermediate parsed stack frame prior to symbol mapping."""

    file_path: str
    line_number: int
    function_name: str


def is_vendor_frame(file_path: str) -> bool:
    """Return True if a stack frame originates from third-party or stdlib/runtime code."""
    normalized = file_path.replace("\\", "/").lower()
    return any(marker in normalized for marker in VENDOR_MARKERS)


def normalize_frame_path(file_path: str, repo_root: Path | None = None) -> str:
    """Normalize a stack frame path to a repo-relative POSIX path when possible."""
    cleaned = file_path.strip().replace("\\", "/")
    if repo_root is not None:
        root_str = repo_root.resolve().as_posix().rstrip("/")
        if cleaned.lower().startswith(root_str.lower() + "/"):
            return cleaned[len(root_str) + 1 :]
    return cleaned.lstrip("./")


def parse_stack_frames(trace_text: str, *, include_vendor: bool = False) -> list[RawStackFrame]:
    """Parse Python tracebacks and Node/V8 stack traces into RawStackFrame objects."""
    frames: list[RawStackFrame] = []
    for line in trace_text.splitlines():
        py_match = PYTHON_FRAME_RE.match(line)
        if py_match:
            fpath, line_str, func_name = py_match.groups()
            if include_vendor or not is_vendor_frame(fpath):
                frames.append(
                    RawStackFrame(
                        file_path=fpath,
                        line_number=max(1, int(line_str)),
                        function_name=func_name or "<module>",
                    )
                )
            continue

        v8_named = V8_NAMED_FRAME_RE.match(line)
        if v8_named:
            func_name, fpath, line_str, _col = v8_named.groups()
            if include_vendor or not is_vendor_frame(fpath):
                frames.append(
                    RawStackFrame(
                        file_path=fpath,
                        line_number=max(1, int(line_str)),
                        function_name=func_name,
                    )
                )
            continue

        v8_anon = V8_ANON_FRAME_RE.match(line)
        if v8_anon:
            fpath, line_str, _col = v8_anon.groups()
            if include_vendor or not is_vendor_frame(fpath):
                frames.append(
                    RawStackFrame(
                        file_path=fpath,
                        line_number=max(1, int(line_str)),
                        function_name="<anonymous>",
                    )
                )
    return frames


def _paths_match(frame_path: str, symbol_path: str) -> bool:
    f_norm = frame_path.replace("\\", "/").lstrip("./")
    s_norm = symbol_path.replace("\\", "/").lstrip("./")
    return f_norm == s_norm or f_norm.endswith("/" + s_norm) or s_norm.endswith("/" + f_norm)


def _extract_snippet(repo_root: Path | None, file_path: str, crash_line: int) -> str:
    if repo_root is None:
        return ""
    candidate = repo_root / file_path
    if not candidate.is_file():
        return ""
    try:
        lines = candidate.read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeDecodeError):
        return ""
    start = max(0, crash_line - 3)
    end = min(len(lines), crash_line + 2)
    return "\n".join(f"{idx + 1}: {lines[idx]}" for idx in range(start, end))


def map_traceback_to_symbols(
    trace_text: str,
    symbols: list[SymbolRecord],
    repo_root: Path | None = None,
) -> list[MappedFrame]:
    """Map non-vendor stack frames to their innermost enclosing AST/tree-sitter symbol."""
    raw_frames = parse_stack_frames(trace_text, include_vendor=False)
    mapped: list[MappedFrame] = []

    for frame in raw_frames:
        rel_path = normalize_frame_path(frame.file_path, repo_root=repo_root)
        matching_symbols = [
            s
            for s in symbols
            if _paths_match(rel_path, s.file_path)
            and s.start_line <= frame.line_number <= s.end_line
        ]
        enclosing = min(
            matching_symbols,
            key=lambda s: s.end_line - s.start_line,
            default=None,
        )
        target_path = enclosing.file_path if enclosing is not None else rel_path
        snippet = _extract_snippet(repo_root, target_path, frame.line_number)
        mapped.append(
            MappedFrame(
                file_path=target_path,
                crash_line=frame.line_number,
                function_name=frame.function_name,
                enclosing_symbol=enclosing,
                source_snippet=snippet,
            )
        )
    return mapped


map_traceback_to_ast = map_traceback_to_symbols
