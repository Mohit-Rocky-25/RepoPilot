# Architecture

How RepoPilot is put together, and why. For how well it works, see [accuracy](../benchmarks/ACCURACY.md).

## The rules it follows

1. **Pin everything to a commit.** A branch is resolved to a commit SHA first, so a line number means the same thing tomorrow.
2. **Never run repository code.** Files are read and parsed. Nothing is installed, built or executed.
3. **Show the evidence.** Each result says why it was picked, and says so when it is not sure.
4. **Work without AI.** A model can only change how an answer is worded. It does not choose the files.

## From a GitHub address to an answer

```mermaid
flowchart TD
  U["owner/repo, issue or pull request"] --> V["Validate the names"]
  V --> S["Resolve the branch to a commit SHA"]
  S --> T["Download the archive and unpack it in memory"]
  T --> F["Keep source first, up to 1,500 files"]
  F --> P["Parse with Tree-sitter: symbols and imports"]
  P --> Q["BM25 index over whole files and over single definitions"]
  P --> G["Import graph and name resolver"]
  Q --> R1["Search, answers, issue guide"]
  G --> R2["Map, change impact, reading order"]
  R1 --> O["Website and MCP server"]
  R2 --> O
```

A folder on your computer follows the same path, but it is read and parsed in the browser.

## Where things live

| Folder | Job |
| :--- | :--- |
| `packages/core` | Shared types and Zod schemas |
| `packages/github` | Address checks, safe downloads, archive reader, choice of files, caches |
| `packages/indexer` | Symbols from Tree-sitter grammars |
| `packages/search` | Splitting identifiers into words, BM25 index, ranked search |
| `packages/navigation` | What a name refers to: definitions, uses and file dependencies |
| `packages/analysis` | Import resolution, folder map, frameworks and entry points |
| `packages/debugging` | Stack trace parser, likely causes, patch check |
| `packages/ai` | Prompts, model providers and the citation check |
| `packages/execution` | The read-only policy |
| `src/lib` | Features built on the packages, listed below |
| `src/app` | Pages and API routes (Next.js App Router) |
| `python-engine` | An earlier engine. It is tested in CI but gets no new features |

| Feature | Start reading at |
| :--- | :--- |
| Issue guide | `src/lib/issueGuide.ts` |
| Change impact and suggested tests | `src/lib/changeImpact.ts` |
| Where to start | `src/lib/readingPath.ts` |
| Pull request reader | `src/lib/pullRequestReader.ts` |
| Code for an answer | `src/lib/codeContextRetriever.ts` |
| MCP tools | `src/lib/mcpTools.ts` |

## How the issue guide ranks files

`buildIssueGuide` gives every source file a score from six kinds of evidence. Within each kind, points run from 0 to 1. Tests, docs and generated files are left out of the ranking.

| Evidence | Weight | Example |
| :--- | :---: | :--- |
| A stack trace passes through the file | 1 | Earlier frames in the list count more |
| The issue names the file | 1 | `src/requests/auth.py` |
| The file defines a name from the issue | 1 | `HTTPDigestAuth`. A name in the title counts double |
| The file contains quoted text from the issue | 1 | Part of an error message |
| The whole file matches the wording (BM25) | 0.5 | |
| One definition in it matches the wording (BM25) | 2 | A single function that covers the topic |

**When it gives up.** With no trace, path, quoted text or known name, and few matching words, the guide returns nothing. A list of random files would waste the reader's time.

**When it says one file stands out.** The first file needs a stated reason and a score at least 1.3 times the second.

The weights were set on 63 bug reports and then tested on 237 others from different repositories. See [the results](../benchmarks/ACCURACY.md#issue-guide-on-fixed-issues-npm-run-evalissues).

## Caching and limits

There is no database. Unpacked repositories stay in the memory of a server process, and are downloaded again when it restarts. A cached copy that needed a private token is never shared with other visitors.

| Limit | Value |
| :--- | :--- |
| Archive | 60 MB compressed |
| Files kept | 1,500, source before tests and docs |
| One file | 512 KB of text |

Request limits are shared between servers when Upstash Redis is set up. Otherwise each server counts for itself, with lower limits.

## Known weak spots

- It reads syntax, not types. In code that relies on inferred types, a language server is more exact.
- Rust, Java, Kotlin and C++ names are matched by spelling only.
- Tests that are not marked as tests are missed. Pylint is the clearest case.

## Decisions

- [001: Zero budget, local first](../decisions/001-zero-budget-architecture.md)
- [002: First design system](../decisions/002-precision-developer-design-system.md) (superseded)
- [GitHub App sign-in](../OAUTH_DESIGN.md) (optional, off by default)
