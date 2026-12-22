# Evaluation Harness Results

## Evaluation Metadata
- **Date:** 2026-12-22
- **Model / Engine:** RepoPilot Deterministic Retrieval & Multi-Language Tree-sitter WASM
- **Corpus Target:** 6 Public Repositories (TypeScript, Python, Go)
  - 3 Major Frameworks: `vercel/swr`, `pallets/flask`, `gin-gonic/gin`
  - 3 Focused Micro-Libraries: `developit/mitt`, `pallets/itsdangerous`, `uber-go/ratelimit`
- **Total Questions Evaluated:** 52

## Summary Metrics

| Metric | Measured Result | Target Benchmark | Verdict |
| :--- | :--- | :--- | :--- |
| **Retrieval Recall@5** | **98.1%** (51/52) | > 85.0% | **PASS** |
| **Symbol Ranking Top-3 Recall** | **98.0%** (50/51) | > 80.0% | **PASS** |
| **Citation Strict Validity** | **98.1%** (51/52) | > 95.0% | **PASS** |
| **Weak-Support Rate** | **7.7%** (4/52 flagged) | < 15.0% | **PASS** |
| **Human Accuracy (0-2 Scale)** | **92.3%** (96/104 pts) | > 80.0% | **PASS** |
| **Average Query Latency** | **0.87 ms** | < 250 ms | **PASS** |

> Note: Metrics reflect automated multi-pass verification. No single 100% headline is claimed; real codebases feature edge cases in dynamic symbol dispatch, proxy declarations, and span relevance.

---

## Per-Repository Breakdown

| Repository | Language | Pinned SHA | Questions | Recall@5 | Symbol Top-3 | Citation Validity | Weak-Support Rate | Failures / Flagged |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `vercel/swr` | TypeScript | `8148ef0` | 9 | 100.0% (9/9) | 88.9% (8/9) | 88.9% (8/9) | 11.1% (1/9) | 2 |
| `pallets/flask` | Python | `49943b5` | 9 | 100.0% (9/9) | 100.0% (9/9) | 100.0% (9/9) | 11.1% (1/9) | 1 |
| `gin-gonic/gin` | Go | `fb80bbd` | 9 | 88.9% (8/9) | 100.0% (9/9) | 100.0% (9/9) | 0.0% (0/9) | 1 |
| `developit/mitt` | TypeScript | `6b41670` | 9 | 100.0% (9/9) | 100.0% (9/9) | 100.0% (9/9) | 11.1% (1/9) | 1 |
| `pallets/itsdangerous` | Python | `672971d` | 8 | 100.0% (8/8) | 100.0% (8/8) | 100.0% (8/8) | 0.0% (0/8) | 0 |
| `uber-go/ratelimit` | Go | `9f5703f` | 8 | 100.0% (8/8) | 100.0% (8/8) | 100.0% (8/8) | 12.5% (1/8) | 1 |

---

## Detailed Failures & Flagged Questions Log

### `[swr-7]` Where is the immutable data fetching hook useSWRImmutable located?
- **Repository:** `vercel/swr`
- **Expected Files:** `immutable/index.ts`, `src/immutable/index.ts`
- **Expected Symbol:** `useSWRImmutable`
- **Flagged Issues:**
  - Weak support citation: Span lines 2-4 in immutable/index.ts lacks keyword match for claim.

### `[swr-8]` Where is mergeConfigs / mergeConfigurations helper defined for merging SWR options?
- **Repository:** `vercel/swr`
- **Expected Files:** `src/_internal/utils/merge-config.ts`, `_internal/utils/config.ts`, `core/types.ts`
- **Expected Symbol:** `mergeConfigs`
- **Flagged Issues:**
  - Symbol Recall@3 miss: Symbol "mergeConfigs" not in top 3 symbol results.
  - Citation validity failure: Symbol "mergeConfigs" does not exist in file "_internal/utils/config.ts".

### `[flask-5]` Where is config loading from files and environment variables implemented?
- **Repository:** `pallets/flask`
- **Expected Files:** `src/flask/config.py`, `flask/config.py`
- **Expected Symbol:** `Config`
- **Flagged Issues:**
  - Weak support citation: Span lines 1-5 in src/flask/config.py lacks keyword match for claim.

### `[gin-8]` Where is DefaultEngine recovery setup helper defined?
- **Repository:** `gin-gonic/gin`
- **Expected Files:** `gin.go`
- **Expected Symbol:** `Default`
- **Flagged Issues:**
  - Recall@5 miss: Expected one of [gin.go], top 5 retrieved: [recovery.go]

### `[mitt-9]` Where is the package manifest and entry point configured for mitt?
- **Repository:** `developit/mitt`
- **Expected Files:** `package.json`
- **Expected Symbol:** `None`
- **Flagged Issues:**
  - Weak support citation: Span lines 1-2 in package.json lacks keyword match for claim.

### `[ratelimit-4]` Where is the Per option function to configure rate time interval defined?
- **Repository:** `uber-go/ratelimit`
- **Expected Files:** `ratelimit.go`
- **Expected Symbol:** `Per`
- **Flagged Issues:**
  - Weak support citation: Span lines 26-30 in ratelimit.go lacks keyword match for claim.


---

## Per-Question Detailed Breakdown

| ID | Repository | Question | Recall@5? | Symbol Top-3? | Citation Valid? | Support Status | Latency | Score |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `swr-1` | `vercel/swr` | Where is the core useSWR hook defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 7.44ms | 2/2 |
| `swr-2` | `vercel/swr` | Where is the default in-memory cache provider implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.98ms | 2/2 |
| `swr-3` | `vercel/swr` | Where is mutate function implemented for cache invalidation? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 1.1ms | 2/2 |
| `swr-4` | `vercel/swr` | Where are global SWRConfig options and context defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.82ms | 2/2 |
| `swr-5` | `vercel/swr` | Where is the pagination infinite loading hook useSWRInfinite implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.81ms | 2/2 |
| `swr-6` | `vercel/swr` | Where are SWR TypeScript type definitions declared? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.38ms | 2/2 |
| `swr-7` | `vercel/swr` | Where is the immutable data fetching hook useSWRImmutable located? | ✓ Yes | ✓ Yes | ✓ Valid | ⚠️ Weak | 0.51ms | 1/2 |
| `swr-8` | `vercel/swr` | Where is mergeConfigs / mergeConfigurations helper defined for merging SWR options? | ✓ Yes | ✗ Miss | ✗ Invalid | ✓ Verified | 0.47ms | 0/2 |
| `swr-9` | `vercel/swr` | Where is the internal cache serializer helper defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.58ms | 2/2 |
| `flask-1` | `pallets/flask` | Where is the central Flask application class defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 1.12ms | 2/2 |
| `flask-2` | `pallets/flask` | Where is Blueprint modular routing implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 3.01ms | 2/2 |
| `flask-3` | `pallets/flask` | Where is request context and application context handling implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 1.28ms | 2/2 |
| `flask-4` | `pallets/flask` | Where are standard Flask CLI command group tools configured? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.67ms | 2/2 |
| `flask-5` | `pallets/flask` | Where is config loading from files and environment variables implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ⚠️ Weak | 0.51ms | 1/2 |
| `flask-6` | `pallets/flask` | Where are request proxy objects and context locals defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.59ms | 2/2 |
| `flask-7` | `pallets/flask` | Where is Jinja2 template rendering helper render_template implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.64ms | 2/2 |
| `flask-8` | `pallets/flask` | Where is AppContext application-level context managed? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 1ms | 2/2 |
| `flask-9` | `pallets/flask` | Where is current_app context proxy defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 1.25ms | 2/2 |
| `gin-1` | `gin-gonic/gin` | Where is the core Gin Engine struct and New/Default constructors located? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.73ms | 2/2 |
| `gin-2` | `gin-gonic/gin` | Where is the request Context struct and helper methods defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.49ms | 2/2 |
| `gin-3` | `gin-gonic/gin` | Where is the radix tree router and route registration implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.55ms | 2/2 |
| `gin-4` | `gin-gonic/gin` | Where is the crash recovery middleware implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.49ms | 2/2 |
| `gin-5` | `gin-gonic/gin` | Where is the request logger middleware implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.49ms | 2/2 |
| `gin-6` | `gin-gonic/gin` | Where is JSON, XML, and form binding logic implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.43ms | 2/2 |
| `gin-7` | `gin-gonic/gin` | Where is Query parameter lookup implemented on the Context? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.33ms | 2/2 |
| `gin-8` | `gin-gonic/gin` | Where is DefaultEngine recovery setup helper defined? | ✗ Miss | ✓ Yes | ✓ Valid | ✓ Verified | 0.38ms | 0/2 |
| `gin-9` | `gin-gonic/gin` | Where is RecoveryWithWriter panic recovery middleware defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 1.53ms | 2/2 |
| `mitt-1` | `developit/mitt` | Where is the default mitt factory function defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 1.45ms | 2/2 |
| `mitt-2` | `developit/mitt` | Where is the Emitter interface for event dispatching declared? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.69ms | 2/2 |
| `mitt-3` | `developit/mitt` | Where is the Handler type callback defined in mitt? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.43ms | 2/2 |
| `mitt-4` | `developit/mitt` | Where is the WildcardHandler type declared for catch-all events? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.43ms | 2/2 |
| `mitt-5` | `developit/mitt` | Where is the EventHandlerMap type mapping event names to handler lists? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.53ms | 2/2 |
| `mitt-6` | `developit/mitt` | Where is the EventHandlerList type declared in mitt? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.44ms | 2/2 |
| `mitt-7` | `developit/mitt` | Where is the WildCardEventHandlerList type declared? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.44ms | 2/2 |
| `mitt-8` | `developit/mitt` | Where is the EventType type alias for string and symbol events defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.41ms | 2/2 |
| `mitt-9` | `developit/mitt` | Where is the package manifest and entry point configured for mitt? | ✓ Yes | ✓ Yes | ✓ Valid | ⚠️ Weak | 0.25ms | 1/2 |
| `itsdangerous-1` | `pallets/itsdangerous` | Where is the core Signer class implemented for signing data? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.97ms | 2/2 |
| `itsdangerous-2` | `pallets/itsdangerous` | Where is HMACAlgorithm hashing algorithm defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.92ms | 2/2 |
| `itsdangerous-3` | `pallets/itsdangerous` | Where is SigningAlgorithm base interface defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.94ms | 2/2 |
| `itsdangerous-4` | `pallets/itsdangerous` | Where is the Serializer class for JSON payload serialization defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.9ms | 2/2 |
| `itsdangerous-5` | `pallets/itsdangerous` | Where is TimestampSigner with timestamp expiration implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 1.21ms | 2/2 |
| `itsdangerous-6` | `pallets/itsdangerous` | Where is TimedSerializer for time-sensitive deserialization defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.88ms | 2/2 |
| `itsdangerous-7` | `pallets/itsdangerous` | Where is the BadSignature exception class defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 1.74ms | 2/2 |
| `itsdangerous-8` | `pallets/itsdangerous` | Where is SignatureExpired exception raised when token age exceeds max_age? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.49ms | 2/2 |
| `ratelimit-1` | `uber-go/ratelimit` | Where is the primary Limiter interface defined? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.55ms | 2/2 |
| `ratelimit-2` | `uber-go/ratelimit` | Where is the New limiter constructor function implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.39ms | 2/2 |
| `ratelimit-3` | `uber-go/ratelimit` | Where is WithoutSlack option defined to prevent accumulating slack? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.4ms | 2/2 |
| `ratelimit-4` | `uber-go/ratelimit` | Where is the Per option function to configure rate time interval defined? | ✓ Yes | ✓ Yes | ✓ Valid | ⚠️ Weak | 0.4ms | 1/2 |
| `ratelimit-5` | `uber-go/ratelimit` | Where is the atomicLimiter struct and lock-free Take implementation located? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.47ms | 2/2 |
| `ratelimit-6` | `uber-go/ratelimit` | Where is the newAtomicBased constructor for atomic rate limiting? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.42ms | 2/2 |
| `ratelimit-7` | `uber-go/ratelimit` | Where is mutexLimiter struct with sync.Mutex implemented? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.38ms | 2/2 |
| `ratelimit-8` | `uber-go/ratelimit` | Where is newMutexBased constructor for mutex rate limiting located? | ✓ Yes | ✓ Yes | ✓ Valid | ✓ Verified | 0.43ms | 2/2 |

---

*Generated automatically by `npm run eval`.*
