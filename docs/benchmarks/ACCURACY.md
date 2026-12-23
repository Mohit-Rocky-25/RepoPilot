# How accurate RepoPilot is

Every figure here can be reproduced with the command next to it. Each section says how the questions were chosen and where the results are weak. None of these figures measures the quality of AI-written answers.

## Retrieval on unseen repositories (`npm run eval:unseen`)

80 questions about 10 repositories that were not used to tune ranking, run through the same loading and retrieval code as the live assistant. Questions and commits: [`eval/unseen.json`](../../eval/unseen.json).

| System | Right file first | Right file in top 5 |
| :--- | :---: | :---: |
| **RepoPilot** | **73%** | **93%** |
| Keyword search only (BM25) | 50% | 88% |

"Where is X defined?" questions reach 100% in the top 5; "How does it do Y?" questions reach 85%. CI fails if the overall figure drops below 85%.

## Issue guide on fixed issues (`npm run eval:issues`)

349 issues, each read at the commit before its fix. A list counts as right when it holds a file that the fix changed.

| Issues | Right file first | Right file in top 5 |
| :--- | :---: | :---: |
| **Python: 237 bug reports** from [SWE-bench Lite](https://github.com/SWE-bench/SWE-bench) (Django, SymPy, scikit-learn, Matplotlib) | **62%** | **82%** |
| The same reports, keyword search only (BM25) | 50% | 73% |
| **JavaScript, TypeScript, Go and Rust: 112 issues** from 11 repositories | **52%** | **76%** |

When the guide says one file stands out (162 of 349), the right file is in the list 94% of the time and first 78% of the time. Otherwise it is in the list 74% of the time.

- Weights were set on 63 other Python reports from eight other repositories.
- The rule for "not enough to go on" was adjusted after a first run on 78 JavaScript, Go and Rust issues, which found it gave up too easily. The 112 issues above are different ones from the same repositories.
- The second set was run through the deployed API. Its issues, commits and results are in [`eval/issues-js-go-rust.json`](../../eval/issues-js-go-rust.json). There is no keyword baseline for it.

## Go to definition (`npm run eval:navigation`)

400 names picked at random from the source of each of eight projects, compared with what the language's own tools answer. The figures cover the 2,132 names that are defined in the repository.

| Language | Reference | Right definition | Among several offered | Right when it says it is sure |
| :--- | :--- | :---: | :---: | :---: |
| **Go** (cobra, echo, mux) | Go type checker | **97.3%** | 2.5% | 100% |
| **JavaScript and TypeScript** (zustand, koa, hono) | TypeScript language service | **89.2%** | 6.2% | 97.8% |
| **Python** (requests, click) | Jedi | **85.5%** | 1.3% | 89.1% |
| **All** | | **91.4%** | 3.7% | 96.7% |

- The rules were written against six other projects (SWR, Express, Axios, Flask, pytest and Gin). The first run on these eight gave 91.3%; two small fixes came after it.
- In Python most of the mistakes are fields that a class declares once with a type and again in `__init__`. RepoPilot shows the first, Jedi the second.
- On zustand, koa and hono the list of uses held 91.5% of the lines TypeScript finds, and 98.2% of what it listed was right (80 names each, counting those it was sure about).
- Rust, Java, Kotlin and C++ are matched by name only, and the page says so.

## Tests to run first (`npm run eval:impact`)

270 past commits from nine projects that changed code together with existing tests, each read as it was before the commit. A list counts as right when it holds a test that the commit changed.

| | Right test first | Right test in top 5 |
| :--- | :---: | :---: |
| **RepoPilot** | **62%** | **82%** |
| Looking for a test with the file's name | 41% | 55% |

- The weights were set on 180 commits from six other projects (74% in the top 5 there).
- Eight of the nine projects reach 67% to 100%. Pylint reaches 7%: most of its tests are plain sample files that nothing marks as tests.
- After a first run, one change was made: when a large repository is cut to 1,500 files, real tests are now kept before test data. That took vite from 27% to 77%.

## Live Full-Repository Benchmarks (`npm run benchmark`, 2026-12-23)

Seven repositories (946 files, 6,229 symbols), six of them read from GitHub at a pinned commit. [Full report](REAL_WORLD_BENCHMARK_REPORT.md).

| Check | Result | Scope |
| :--- | :---: | :--- |
| Retrieval on the tuning set | R@1 `78.9%` · R@5 `96.2%` · MRR `0.867` | 52 questions, 7 repositories. Ranking was tuned on these, so use the unseen figures above to judge quality |
| Symbol in top 3 | `94.2%` | Questions with an expected symbol |
| Citation validator | `20/20` | 8 valid, 4 weak, 8 invented or hostile claims |
| Stack trace parsing | Frames `100%` · culprit first `8/8` | 10 traces in 6 languages |
| Diff verifier | `17/17` | Clean, shifted, mismatched and invalid patches |

`npm run eval` is a smaller offline check for quick feedback. [Its results](../eval-results.md).
