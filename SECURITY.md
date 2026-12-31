# Security

## Reporting a vulnerability

Please **do not open a public issue**. Email `yadavmohit12243@gmail.com` with:

1. What the problem is and what it allows.
2. Steps to reproduce it, or an address that triggers it.

You will get a reply within 48 hours. Fixes go to the `main` branch, which is the only supported version.

## What RepoPilot does with untrusted code

RepoPilot reads repositories written by strangers, so all of their content is treated as data. It never installs, builds or runs anything from a repository, and never writes to one.

| Risk | What stops it |
| :--- | :--- |
| Requests to internal addresses | Server downloads accept HTTPS only, from `github.com`, `api.github.com` and `codeload.github.com`. The name is resolved once, private and reserved addresses are refused, and the connection uses that checked address. Each of at most three redirects is checked again |
| Custom AI addresses | Checked the same way. Only a local Ollama may use a loopback address |
| Harmful archives | At most 60 MB compressed and 160 MB unpacked, 1,500 files kept. Links are skipped. Device files, `..` and absolute paths are refused |
| Path tricks in requests | Encoded paths are decoded several times before `..`, null bytes, drive letters and network shares are refused |
| Scripts in diagrams | SVG is cleaned before it is shown |
| Instructions hidden in code | Files are passed to a model as marked, untrusted data. Citations that do not exist in the commit are removed |
| Too many requests | Limits per address for each kind of route |

## Keys and tokens

| Secret | Where it is kept |
| :--- | :--- |
| Your GitHub token | Browser `sessionStorage`, until the tab closes |
| Your AI key | Browser `sessionStorage`, until the tab closes |
| GitHub or Google sign-in | An encrypted, `HttpOnly` cookie |
| Server settings | Environment variables |

Keys pass through the server with your request and are not saved there. Known key formats are removed from error messages.

## What it does not protect against

- **Prompt injection is reduced, not solved.** A file can still influence the wording of an AI answer. Check the lines it cites.
- **Patches are checked as text only.** Review one and run your own tests before you apply it.
- **Without Upstash Redis, request limits are per server.** They reset when a server restarts.
- **The content security policy still allows inline scripts,** so it is not a full second barrier against script injection.

## Checks on every pull request

CI scans for committed secrets (`npm run security:scan`), fails on high-severity advisories in production packages (`npm audit`), and runs the tests in `tests/security`. Dependabot opens updates.
