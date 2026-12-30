# Contributing to RepoPilot

Bug reports, fixes and ideas are welcome. For anything larger than a small fix, please open an issue first so we can agree on the approach.

## Set up

You need Node.js 22.12 or newer and npm 10 or newer.

```bash
git clone https://github.com/Mohit-Rocky-25/RepoPilot.git
cd RepoPilot
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). No keys are needed for public repositories. GitHub allows 60 requests an hour without a token, so set `GITHUB_TOKEN` in `.env.local` if you hit that limit.

## Find your way around

The [architecture page](docs/architecture/ARCHITECTURE.md) shows how the parts fit and which file to open for each feature. In short:

- `packages/` holds the logic. It does not depend on React.
- `src/lib/` builds features from those packages.
- `src/app/` and `src/components/` are the interface.

`python-engine/` is an earlier version that gets no new features. Please send only fixes there.

## Before you open a pull request

```bash
npm run lint
npm run typecheck
npm test
npm run security:scan
```

| If you changed | Also run |
| :--- | :--- |
| Anything on a page | `npm run test:e2e` |
| Colours or theme | `npm run theme:check` |
| Search or answers | `npm run eval:unseen` |
| The issue guide | `npm run eval:issues -- quick` |
| Definitions and uses | `npm run eval:navigation -- quick` |
| Suggested tests | `npm run eval:impact -- quick` |

CI runs all of these.

## What makes a change easy to merge

1. **One change per pull request.** Say what was wrong, what you changed and how you checked it.
2. **A test that fails without your change.**
3. **No claim without a measurement.** If a number in the docs changes, include the command that produced it.
4. **Accuracy may not be tuned on the test sets.** Use the tuning sets named in [the accuracy page](docs/benchmarks/ACCURACY.md).
5. **Repository code is never run,** and keys are never logged or stored on the server.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org), for example `fix(search): match names that start with an underscore`.

By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md).
