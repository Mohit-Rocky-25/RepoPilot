"""Closed-loop patch verification in an isolated temporary git worktree."""

from __future__ import annotations

import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from repopilot.models import PatchVerificationResult

_ALLOWED_TEST_RUNNERS: frozenset[str] = frozenset(
    {"pytest", "npm", "npx", "go", "cargo", "vitest"}
)
_ALLOWED_NPX_TARGETS: frozenset[str] = frozenset({"vitest", "jest", "tsc", "pytest"})
_SHELL_META_RE = re.compile(r"[;&|`$><\n\r\0]")


def _detect_test_command(worktree: Path) -> list[str]:
    if (worktree / "pyproject.toml").is_file() or (worktree / "pytest.ini").is_file():
        return [sys.executable, "-m", "pytest"]
    if (worktree / "package.json").is_file():
        npm_bin = shutil.which("npm") or "npm"
        return [npm_bin, "test"]
    return [sys.executable, "-m", "pytest"]


def validate_test_command(cmd: list[str]) -> list[str]:
    """Strictly allowlist safe test runner commands and reject shell metacharacters."""
    if not isinstance(cmd, list) or not cmd:
        raise ValueError("test_cmd must be a non-empty list of strings.")
    if any(not isinstance(arg, str) or not arg for arg in cmd):
        raise ValueError("test_cmd entries must be non-empty strings.")
    for arg in cmd:
        if _SHELL_META_RE.search(arg):
            raise ValueError(f"Rejected test_cmd argument containing shell metacharacters: {arg!r}")

    executable = cmd[0]
    exe_name = Path(executable).name.lower()
    exe_stem = re.sub(r"\.(exe|cmd|bat)$", "", exe_name)

    # Allow current interpreter (or python/python3) strictly for `-m pytest`.
    is_python_exe = (
        Path(executable).resolve() == Path(sys.executable).resolve()
        or exe_stem in {"python", "python3"}
    )
    is_python_pytest = (
        is_python_exe
        and len(cmd) >= 3
        and cmd[1] == "-m"
        and cmd[2] == "pytest"
    )
    if is_python_pytest:
        return [sys.executable, *cmd[1:]]

    if exe_stem not in _ALLOWED_TEST_RUNNERS:
        allowed_list = ", ".join(sorted(_ALLOWED_TEST_RUNNERS))
        raise ValueError(
            f"Disallowed test command '{executable}'. Allowed test runners: {allowed_list}."
        )

    # Restrict runner subcommands so allowlisted binaries can't run arbitrary scripts/installs.
    if exe_stem == "go" and (len(cmd) < 2 or cmd[1] != "test"):
        raise ValueError("Only 'go test ...' is permitted for Go verification.")
    if exe_stem == "cargo" and (len(cmd) < 2 or cmd[1] not in {"test", "check"}):
        raise ValueError("Only 'cargo test ...' or 'cargo check ...' is permitted.")
    if exe_stem == "npm" and (len(cmd) < 2 or cmd[1] not in {"test", "run"}):
        raise ValueError("Only 'npm test ...' or 'npm run ...' is permitted.")
    if exe_stem == "npx" and (len(cmd) < 2 or cmd[1].lower() not in _ALLOWED_NPX_TARGETS):
        allowed_npx = ", ".join(sorted(_ALLOWED_NPX_TARGETS))
        raise ValueError(f"Only npx invocations for [{allowed_npx}] are permitted.")

    resolved = shutil.which(exe_stem) or executable
    return [resolved, *cmd[1:]]


def _has_valid_head(repo_root: Path) -> bool:
    res = subprocess.run(
        ["git", "-C", str(repo_root), "rev-parse", "--verify", "HEAD"],
        capture_output=True,
        text=True,
        timeout=15.0,
    )
    return res.returncode == 0


def _is_worktree_dirty(repo_root: Path) -> bool:
    res = subprocess.run(
        ["git", "-C", str(repo_root), "status", "--porcelain"],
        capture_output=True,
        text=True,
        timeout=15.0,
    )
    return res.returncode == 0 and bool(res.stdout.strip())


def verify_patch(
    repo_path: Path,
    unified_diff: str,
    test_cmd: list[str] | None = None,
    *,
    timeout: float = 120.0,
) -> PatchVerificationResult:
    """Apply a unified diff in an isolated git worktree/copy and run allowlisted tests."""
    # Validate custom test_cmd up-front before touching the filesystem or git.
    validated_cmd: list[str] | None = None
    if test_cmd is not None:
        validated_cmd = validate_test_command(test_cmd)

    root = repo_path.resolve()
    if not root.is_dir():
        return PatchVerificationResult(
            applied_cleanly=False,
            tests_passed=False,
            exit_code=1,
            stderr_tail=f"Repository directory not found: {root}",
        )

    temp_parent = Path(tempfile.mkdtemp(prefix="repopilot_verify_"))
    worktree_dir = temp_parent / "worktree"
    is_git = (root / ".git").exists()
    use_worktree = False

    try:
        can_use_worktree = is_git and _has_valid_head(root) and not _is_worktree_dirty(root)
        if can_use_worktree:
            wt_res = subprocess.run(
                ["git", "-C", str(root), "worktree", "add", "--detach", str(worktree_dir)],
                capture_output=True,
                text=True,
                timeout=30.0,
            )
            if wt_res.returncode == 0:
                use_worktree = True
            else:
                shutil.copytree(
                    root, worktree_dir, ignore=shutil.ignore_patterns(".venv", "node_modules")
                )
        else:
            shutil.copytree(
                root, worktree_dir, ignore=shutil.ignore_patterns(".venv", "node_modules")
            )

        patch_file = temp_parent / "candidate.diff"
        # Force LF newlines so Windows CRLF does not break `git apply`.
        normalized_diff = unified_diff.replace("\r\n", "\n")
        patch_file.write_text(normalized_diff, encoding="utf-8", newline="\n")

        if not use_worktree and not (worktree_dir / ".git").exists():
            subprocess.run(["git", "init"], cwd=str(worktree_dir), check=True, capture_output=True)

        check_res = subprocess.run(
            ["git", "-C", str(worktree_dir), "apply", "--check", str(patch_file)],
            capture_output=True,
            text=True,
            timeout=30.0,
        )
        if check_res.returncode != 0:
            return PatchVerificationResult(
                applied_cleanly=False,
                tests_passed=False,
                exit_code=check_res.returncode,
                stdout_tail=check_res.stdout[-1500:],
                stderr_tail=check_res.stderr[-1500:],
            )

        apply_res = subprocess.run(
            ["git", "-C", str(worktree_dir), "apply", str(patch_file)],
            capture_output=True,
            text=True,
            timeout=30.0,
        )
        if apply_res.returncode != 0:
            return PatchVerificationResult(
                applied_cleanly=False,
                tests_passed=False,
                exit_code=apply_res.returncode,
                stdout_tail=apply_res.stdout[-1500:],
                stderr_tail=apply_res.stderr[-1500:],
            )

        cmd = validated_cmd if validated_cmd is not None else _detect_test_command(worktree_dir)
        test_res = subprocess.run(
            cmd,
            cwd=str(worktree_dir),
            capture_output=True,
            text=True,
            timeout=timeout,
            shell=False,
        )
        return PatchVerificationResult(
            applied_cleanly=True,
            tests_passed=test_res.returncode == 0,
            exit_code=test_res.returncode,
            stdout_tail=test_res.stdout[-1500:],
            stderr_tail=test_res.stderr[-1500:],
        )
    except subprocess.TimeoutExpired as exc:
        return PatchVerificationResult(
            applied_cleanly=True,
            tests_passed=False,
            exit_code=124,
            stderr_tail=f"Verification timed out after {timeout}s: {exc}",
        )
    finally:
        if use_worktree:
            subprocess.run(
                ["git", "-C", str(root), "worktree", "remove", "--force", str(worktree_dir)],
                capture_output=True,
                text=True,
            )
        shutil.rmtree(temp_parent, ignore_errors=True)
