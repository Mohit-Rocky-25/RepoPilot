"""Closed-loop patch verification in an isolated temporary git worktree."""

from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from repopilot.models import PatchVerificationResult


def _detect_test_command(worktree: Path) -> list[str]:
    if (worktree / "pyproject.toml").is_file() or (worktree / "pytest.ini").is_file():
        return [sys.executable, "-m", "pytest"]
    if (worktree / "package.json").is_file():
        npm_bin = shutil.which("npm") or "npm"
        return [npm_bin, "test"]
    return [sys.executable, "-m", "pytest"]


def verify_patch(
    repo_path: Path,
    unified_diff: str,
    test_cmd: list[str] | None = None,
    *,
    timeout: float = 120.0,
) -> PatchVerificationResult:
    """Apply a unified diff in an isolated git worktree/copy and run tests."""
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
        if is_git:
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
        patch_file.write_text(unified_diff, encoding="utf-8")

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

        cmd = test_cmd if test_cmd is not None else _detect_test_command(worktree_dir)
        test_res = subprocess.run(
            cmd,
            cwd=str(worktree_dir),
            capture_output=True,
            text=True,
            timeout=timeout,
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
