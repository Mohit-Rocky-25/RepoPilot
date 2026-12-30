<div align="center">

<img src="public/logo-mark.svg" alt="" width="72" height="72">

# RepoPilot

**Paste a GitHub issue and see which files it is about. Open any repository and see what depends on what.**

### [repo-pilot-git.vercel.app](https://repo-pilot-git.vercel.app)

[![CI](https://github.com/Mohit-Rocky-25/RepoPilot/actions/workflows/ci.yml/badge.svg)](https://github.com/Mohit-Rocky-25/RepoPilot/actions/workflows/ci.yml)
[![Open in RepoPilot](https://repo-pilot-git.vercel.app/badge.svg)](https://repo-pilot-git.vercel.app/Mohit-Rocky-25/RepoPilot)
[![License: MIT](https://img.shields.io/badge/License-MIT-16A34A.svg)](LICENSE)

[Features](#features) · [Accuracy](#accuracy) · [How it works](#how-it-works) · [Run it locally](#run-it-locally) · [Limits](#limits-and-alternatives) · [Contributing](#contributing)

<a href="https://repo-pilot-git.vercel.app"><img src="docs/images/home.jpg" alt="The RepoPilot home page: a box for a GitHub address beside real source code from vercel/swr" width="900"></a>

</div>

The hardest part of a first contribution is often finding the right file. RepoPilot reads a public GitHub repository, or a folder on your computer, and shows where a name is defined, what a change could affect, which tests to run, and which files an issue is about.

- **Nothing to install.** Open the website. You need no account and no API key.
- **No AI in the core.** It parses the code and follows its imports, so each result points to lines you can check.
- **Measured.** On 237 real Python bug reports, the right file was in its top five 82% of the time. Keyword search managed 73%.

## Try it

| Open | To see |
| :--- | :--- |
| [pallets/flask](https://repo-pilot-git.vercel.app/pallets/flask) | A repository in the code explorer |
| [Flask's map](https://repo-pilot-git.vercel.app/architecture?owner=pallets&repo=flask) | Which folders and files depend on each other |
| [psf/requests issue 7661](https://repo-pilot-git.vercel.app/psf/requests/issues/7661) | The files an issue is most likely about |
| [gin-gonic/gin pull request 4227](https://repo-pilot-git.vercel.app/gin-gonic/gin/pull/4227) | What a pull request affects |

**Shortcut:** on any GitHub repository, file, issue or pull request, replace `github.com` in the address with `repo-pilot-git.vercel.app`.

## Features

| | What it does |
| :--- | :--- |
| **[Explore](https://repo-pilot-git.vercel.app/explore)** | Browse the code, and select any name to see where it is defined and used. *Where to start* suggests up to seven files to read first |
| **Change impact** | *What depends on this file?* lists the files that use it and the tests to run first |
| **[Map](https://repo-pilot-git.vercel.app/architecture)** | Folders and files with real import counts, plus a 3D view and Mermaid export |
| **[Start an issue](https://repo-pilot-git.vercel.app/issues)** | Paste a GitHub issue to get the likely files, exact lines, the reason for each and a reading order. It says so when there is not enough to go on |
| **[Read a pull request](https://repo-pilot-git.vercel.app/pulls)** | See what each changed file affects and which changes have no matching test change |
| **[Search and ask](https://repo-pilot-git.vercel.app/search)** | Search names, paths and full text, or type a question to get an answer that cites lines |
| **[Debug](https://repo-pilot-git.vercel.app/debugging)** | Paste a stack trace to find the likely cause, then check a patch in memory. Reads Node, Python, Go, Rust, Java and C# traces |

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/impact.jpg" alt="Flask's templating.py beside a panel listing the three files that use it and the tests to run first"><br><b>Change impact.</b> What uses a file, and which tests to run.</td>
    <td width="50%" valign="top"><img src="docs/images/issue-guide.jpg" alt="A requests issue with src/requests/auth.py listed first and the reasons it was picked"><br><b>Start an issue.</b> The likely files, each with its reasons.</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/map.jpg" alt="Flask's source files grouped by how much other code depends on them, with arrows for imports"><br><b>Map.</b> Flask's source, grouped by how much other code depends on each file.</td>
  </tr>
</table>

### Languages

| | Languages |
| :--- | :--- |
| Symbols | TypeScript, JavaScript, Python, Go, Rust, Java, Kotlin, C++ |
| Import map | TypeScript, JavaScript, Python, Go, Rust |
| Go to definition through imports | TypeScript, JavaScript, Python, Go (others match by name, and the page says so) |

## Accuracy

Measured on real projects that were not used to tune the ranking, except where the full report says otherwise.

| Task | Tested on | Right answer first | In the top 5 | Simple baseline, top 5 |
| :--- | :--- | :---: | :---: | :---: |
| Find the file that answers a question | 80 questions, 10 repositories | **73%** | **93%** | 88% (keyword search) |
| Find the file behind a Python bug report | 237 reports from SWE-bench Lite | **62%** | **82%** | 73% (keyword search) |
| Find the file behind a JavaScript, TypeScript, Go or Rust issue | 112 issues, 11 repositories | **52%** | **76%** | Not measured |
| Suggest the tests to run | 270 past commits, 9 projects | **62%** | **82%** | 55% (matching file names) |

Go to definition is right for **91.4%** of 2,132 names in eight projects, checked against each language's own tools.

Results vary by project: suggested tests reach only 7% on Pylint. The quality of AI-written answers has not been measured. **[Full results, methods and weak spots](docs/benchmarks/ACCURACY.md)**

## How it works

```mermaid
flowchart LR
  A["GitHub repository"] --> B["Pin to a commit and read source files first"]
  L["Local folder"] --> C
  B --> C["Tree-sitter: symbols and imports"]
  C --> D["Search: symbols and BM25 full text"]
  C --> E["Import graph and name lookup"]
  D --> F["Search, answers, issue guide, debugging"]
  E --> G["Map, change impact, reading order, pull requests"]
  F --> H["Website and MCP server"]
  G --> H
```

**How it finds the files behind an issue:** it scores each source file on stack traces, file paths, names the file defines, quoted error text, and how well the file and its single definitions match the wording. If there is too little to go on, it says so instead of guessing. [The weights and rules](docs/architecture/ARCHITECTURE.md#how-the-issue-guide-ranks-files)

Built with Next.js 15, React 18, TypeScript, Tailwind CSS and Tree-sitter. There is no database.

```text
src/app/         Pages and API routes
src/components/  Interface
src/lib/         Issue guide, change impact, MCP tools, rate limits
packages/        Parsing, search, navigation, analysis, AI and debugging
eval/            Questions, issues and commits used to measure accuracy
tests/           Unit and browser tests
python-engine/   Earlier engine: still tested, no new features
```

More detail: [architecture and where to start reading](docs/architecture/ARCHITECTURE.md) · [design system](DESIGN.md) · [changelog](CHANGELOG.md)

## Run it locally

You need Node.js 22.12 or newer and npm 10 or newer.

```bash
git clone https://github.com/Mohit-Rocky-25/RepoPilot.git
cd RepoPilot
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Public repositories work without any settings. For the rest, copy `.env.example` to `.env.local`:

| Variable | Needed for |
| :--- | :--- |
| `AUTH_SECRET` | Sign-in |
| `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | GitHub sign-in, and GitHub's higher request limit |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google sign-in |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Rate limits shared between servers |
| `ENABLE_HOSTED_AI_FREE_TIER`, `HOSTED_AI_API_KEY` | AI answers paid for by the site's owner |

To host your own copy, see the [deployment guide](DEPLOYMENT.md).

## Use it with AI coding agents

RepoPilot is also a [Model Context Protocol](https://modelcontextprotocol.io) server, so Claude, Cursor and other agents can ask it about any public repository. It is read-only and needs no key.

```bash
# Claude Code
claude mcp add --transport http repopilot https://repo-pilot-git.vercel.app/api/mcp
```

For clients that use a JSON file:

```json
{
  "mcpServers": {
    "repopilot": { "url": "https://repo-pilot-git.vercel.app/api/mcp" }
  }
}
```

| Tool | What the agent gets |
| :--- | :--- |
| `where_to_start` | Up to seven files to read first, in order |
| `search_code` | Files, symbols and lines that match a name or some text |
| `find_definition` | Where a name is defined and where it is used |
| `what_depends_on` | The files that use a file, and the tests to run after changing it |
| `files_for_issue` | The files an issue is most likely about |

## Choose Your AI Setup

AI is optional. It only changes how answers in **Ask** are written.

| Mode | Cost | Where the question goes | What you need |
| :--- | :--- | :--- | :--- |
| **Offline Mode** (default) | Free | No AI model is used | Nothing |
| **Local Ollama** | Free | A model on your own computer | 16 GB+ RAM for a 7B model (`qwen2.5-coder:7b`), or 8 GB RAM for a 1.5B model (`qwen2.5-coder:1.5b`) |
| **Bring-Your-Own Key** | Your provider's rates | The provider you choose | An API key, kept in `sessionStorage` |

Set it up under [Settings → AI](https://repo-pilot-git.vercel.app/settings/ai).

## Privacy and security

- **Read-only.** RepoPilot never runs repository code, and never writes to a repository.
- **Local folders stay in your browser** unless you choose a cloud AI mode. Then only the files that fit the question are sent, and the page says so.
- **Your AI key** is kept in the browser's `sessionStorage` and sent only with your requests. It is not saved on the server.
- **Sign-in is optional** and asks GitHub for `read:user` only, which gives no access to private repositories.
- **Pinned to a commit.** Citations are verified to exist in the pinned commit; invalid citations are stripped. Relevance is still for you to judge.

To report a vulnerability, see the [security policy](SECURITY.md).

## Limits and alternatives

- **One repository at a time**, up to a 60 MB archive, 1,500 files and 512 KB a file. In larger ones, source code is kept before tests and docs.
- **It reads syntax, not types.** A language server is more exact when types decide what a name means.
- **It does not edit code.** It can check a patch, but you apply it yourself.

| If you want | Consider |
| :--- | :--- |
| An agent that edits your files and commits | [Aider](https://aider.chat) |
| A written wiki generated from a repository | [DeepWiki](https://deepwiki.com) |
| Search and an assistant across a company's repositories | [Sourcegraph Cody](https://sourcegraph.com) (Enterprise plans only) |

## Contributing

Issues and pull requests are welcome. The [contributing guide](CONTRIBUTING.md) covers setup, where to look and which checks to run. If RepoPilot points you to the wrong file for an issue, [open an issue](https://github.com/Mohit-Rocky-25/RepoPilot/issues/new/choose) with the link: wrong answers are the most useful reports. Before you open a pull request, run:

```bash
npm run lint && npm run typecheck && npm test
```

CI also runs the browser tests, a security scan and short versions of the accuracy checks.

**Add the badge to your own project:**

```markdown
[![Open in RepoPilot](https://repo-pilot-git.vercel.app/badge.svg)](https://repo-pilot-git.vercel.app/OWNER/REPO)
```

## License

[MIT](LICENSE). Created and maintained by [Mohit Sai](https://github.com/Mohit-Rocky-25). RepoPilot is an independent project and is not affiliated with GitHub.
