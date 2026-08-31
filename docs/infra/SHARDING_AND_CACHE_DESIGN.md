# Repository Sharding Topology & In-Memory Caching Design

Infrastructure architecture for high-throughput repository cloning, symbol indexing, and multi-tenant cache tiering in RepoPilot.

## 1. Storage Tiering Architecture

- **Tier 1 (L1 In-Memory):** Ultra-fast LRU cache for hot AST nodes and symbol lookups with sub-millisecond retrieval.
- **Tier 2 (L2 Local SSD):** Embedded key-value database (RocksDB / LMDB) storing serialized tree-sitter parse trees per git commit SHA.
- **Tier 3 (L3 Cloud Blob / Persistent Index):** Scalable object storage holding complete semantic index snapshots and vector embeddings.

## 2. Invalidation & Cache Consistency

- Commits trigger diff-based invalidation: only modified files and their direct forward call-graph dependents are scheduled for reparsing.
