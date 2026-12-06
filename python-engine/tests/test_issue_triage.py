"""Tests for issue triage, traceback extraction, AST mapping, and PR review intelligence."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from repopilot.api import app as fastapi_app
from repopilot.github_client import SSRFViolationError
from repopilot.issue_triage import (
    RateLimitError,
    clear_triage_cache,
    extract_traceback_from_markdown,
    fetch_triage_issues,
    investigate_issue,
)

api_client = TestClient(fastapi_app)


def test_extract_traceback_from_markdown() -> None:
    md_py = (
        "App crashes on login:\n"
        "```python\n"
        "Traceback (most recent call last):\n"
        '  File "src/auth.py", line 14, in login\n'
        "    return verify(token)\n"
        "ValueError: invalid token\n"
        "```\n"
    )
    extracted = extract_traceback_from_markdown(md_py)
    assert extracted is not None
    assert "Traceback (most recent call last):" in extracted
    assert 'File "src/auth.py", line 14, in login' in extracted

    md_v8 = "Crash:\n    at Router.dispatch (src/router.ts:22:5)\n"
    extracted_v8 = extract_traceback_from_markdown(md_v8)
    assert extracted_v8 is not None
    assert "Router.dispatch" in extracted_v8

    assert extract_traceback_from_markdown("No stack trace here, just a feature request.") is None


@pytest.mark.anyio
async def test_fetch_triage_issues_filters_prs_classifies_and_caches() -> None:
    clear_triage_cache()
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(
            200,
            headers={"etag": '"etag-1"'},
            json=[
                {
                    "number": 101,
                    "title": "Crash with traceback on empty config",
                    "html_url": "https://github.com/vercel/swr/issues/101",
                    "state": "open",
                    "labels": [{"name": "bug"}, {"name": "p0"}],
                    "created_at": "2026-12-01T00:00:00Z",
                    "updated_at": "2026-12-05T00:00:00Z",
                    "comments": 3,
                    "body": (
                        'Traceback (most recent call last):\n'
                        '  File "app.py", line 5, in run\n'
                        'RuntimeError: boom'
                    ),
                },
                {
                    "number": 102,
                    "title": "Add docs example for hooks",
                    "html_url": "https://github.com/vercel/swr/issues/102",
                    "state": "open",
                    "labels": [{"name": "good first issue"}, {"name": "documentation"}],
                    "created_at": "2026-12-01T00:00:00Z",
                    "updated_at": "2026-12-04T00:00:00Z",
                    "comments": 1,
                    "body": "Please clarify the quickstart.",
                },
                {
                    "number": 103,
                    "title": "Refactor scheduler across modules",
                    "html_url": "https://github.com/vercel/swr/issues/103",
                    "state": "open",
                    "labels": [{"name": "bug"}],
                    "created_at": "2026-12-01T00:00:00Z",
                    "updated_at": "2026-12-03T00:00:00Z",
                    "comments": 0,
                    "body": "Touches a.py, b.py, c.py, d.py, and e.py.",
                },
                {
                    "number": 104,
                    "title": "PR returned by GitHub issues endpoint",
                    "html_url": "https://github.com/vercel/swr/pull/104",
                    "state": "open",
                    "pull_request": {"url": "https://api.github.com/repos/vercel/swr/pulls/104"},
                    "labels": [],
                    "created_at": "2026-12-01T00:00:00Z",
                    "updated_at": "2026-12-02T00:00:00Z",
                    "comments": 0,
                    "body": "",
                },
            ],
        )

    transport = httpx.MockTransport(handler)
    items = await fetch_triage_issues("vercel/swr", transport=transport)

    assert len(items) == 3  # PR #104 filtered out
    assert items[0].number == 101
    assert items[0].severity == "critical"
    assert items[0].difficulty == "intermediate"
    assert items[0].has_traceback is True

    assert items[1].number == 102
    assert items[1].severity == "low"
    assert items[1].difficulty == "beginner"
    assert items[1].has_traceback is False

    assert items[2].number == 103
    assert items[2].severity == "medium"
    assert items[2].difficulty == "advanced"  # >4 distinct files

    # Second call hits TTL cache with zero extra HTTP requests
    cached_items = await fetch_triage_issues("https://github.com/vercel/swr", transport=transport)
    assert len(cached_items) == 3
    assert call_count == 1


@pytest.mark.anyio
async def test_fetch_triage_issues_rate_limit_and_ssrf() -> None:
    clear_triage_cache()

    with pytest.raises(SSRFViolationError):
        await fetch_triage_issues("https://evil.example.com/owner/repo")

    def rate_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            403,
            headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "1796540000"},
            json={"message": "API rate limit exceeded"},
        )

    with pytest.raises(RateLimitError) as exc_info:
        await fetch_triage_issues(
            "pallets/flask",
            transport=httpx.MockTransport(rate_handler),
        )
    assert exc_info.value.reset_at is not None


@pytest.mark.anyio
async def test_investigate_issue_maps_real_ast_and_pr_reviews(tmp_path: Path) -> None:
    src_dir = tmp_path / "src"
    src_dir.mkdir()
    target_py = src_dir / "session.py"
    target_py.write_text(
        "class SessionStore:\n"
        "    def load(self, token: str) -> dict[str, str]:\n"
        "        if not token:\n"
        "            raise ValueError('empty token')\n"
        "        return {'token': token}\n",
        encoding="utf-8",
    )

    stale_date = (datetime.now(tz=UTC) - timedelta(days=25)).isoformat()

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/repos/acme/demo/issues/42"):
            return httpx.Response(
                200,
                json={
                    "number": 42,
                    "title": "ValueError crash in SessionStore.load",
                    "html_url": "https://github.com/acme/demo/issues/42",
                    "state": "open",
                    "labels": [{"name": "bug"}, {"name": "good first issue"}],
                    "created_at": "2026-11-01T00:00:00Z",
                    "updated_at": "2026-11-10T00:00:00Z",
                    "comments": 2,
                    "body": (
                        "Repro:\n```python\nTraceback (most recent call last):\n"
                        f'  File "{target_py}", line 4, in load\n'
                        "    raise ValueError('empty token')\n"
                        "ValueError: empty token\n```"
                    ),
                },
            )
        if "/search/issues" in url:
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "number": 88,
                            "title": "WIP: handle empty token in SessionStore",
                            "state": "open",
                            "html_url": "https://github.com/acme/demo/pull/88",
                            "updated_at": stale_date,
                            "user": {"login": "contributor1"},
                        }
                    ]
                },
            )
        if url.endswith("/repos/acme/demo/pulls/88/comments?per_page=10"):
            return httpx.Response(
                200,
                json=[
                    {
                        "user": {"login": "maintainer"},
                        "body": "Please add a unit test for empty token handling.",
                        "path": "src/session.py",
                        "created_at": "2026-11-05T12:00:00Z",
                        "html_url": "https://github.com/acme/demo/pull/88#discussion_r1",
                    }
                ],
            )
        return httpx.Response(404)

    report = await investigate_issue(
        "acme/demo",
        42,
        local_repo_path=tmp_path,
        transport=httpx.MockTransport(handler),
    )

    assert report.issue.number == 42
    assert report.issue.claimability == "stale_pr"
    assert report.extracted_traceback is not None
    assert len(report.mapped_frames) == 1
    assert report.mapped_frames[0].enclosing_symbol is not None
    assert report.mapped_frames[0].enclosing_symbol.qualified_name == "SessionStore.load"
    assert len(report.linked_prs) == 1
    assert report.linked_prs[0].is_stale is True
    assert len(report.linked_prs[0].review_comments) == 1
    assert "unit test" in report.linked_prs[0].review_comments[0].body
    assert "Fixes #42" in report.pr_draft_markdown
    assert "SessionStore.load" in report.pr_draft_markdown


def test_api_triage_rejects_ssrf_url() -> None:
    res = api_client.post("/issues/triage", json={"repo_url": "https://evil.com/foo/bar"})
    assert res.status_code == 400
