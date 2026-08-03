# Distributed Tracing & Query Latency Benchmarks

Performance metrics, tracing instrumentation, and Service Level Objectives (SLOs) for RepoPilot repository intelligence queries.

## 1. Latency Targets & SLO Thresholds

| Operation | p50 Target | p95 Target | p99 Target | Max Permissible |
|---|---|---|---|---|
| Symbol Definition Lookup | < 25 ms | < 75 ms | < 140 ms | 250 ms |
| Call Hierarchy Traversal | < 45 ms | < 110 ms | < 190 ms | 350 ms |
| Semantic Code Search | < 80 ms | < 180 ms | < 290 ms | 500 ms |
| Dependency Blast-Radius Calculation | < 120 ms | < 260 ms | < 450 ms | 800 ms |

## 2. Distributed Tracing Instrumentation

- OpenTelemetry (OTel) spans wrap each AST query stage: parsing, symbol resolution, and vector reranking.
- Propagates trace-context across client sessions and caching layers for latency bottleneck identification.
