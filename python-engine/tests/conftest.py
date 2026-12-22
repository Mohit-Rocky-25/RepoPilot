"""Shared pytest fixtures for RepoPilot python-engine tests."""

from __future__ import annotations

import os
from pathlib import Path

import pytest


@pytest.fixture(autouse=True)
def allow_pytest_tmp_roots(
    monkeypatch: pytest.MonkeyPatch, tmp_path_factory: pytest.TempPathFactory
) -> None:
    """Permit pytest tmp dirs in API containment checks without relaxing prod defaults."""
    base_tmp = str(tmp_path_factory.getbasetemp().resolve())
    cwd = str(Path.cwd().resolve())
    existing = os.environ.get("REPOPILOT_ALLOWED_ROOTS", "")
    parts = [p for p in existing.split(os.pathsep) if p]
    for candidate in (cwd, base_tmp):
        if candidate not in parts:
            parts.append(candidate)
    monkeypatch.setenv("REPOPILOT_ALLOWED_ROOTS", os.pathsep.join(parts))
