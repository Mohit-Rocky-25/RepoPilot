# LLM Prompt Caching & Context Window Optimization

Strategies for maximizing LLM cache hit rates and minimizing token consumption during deep codebase debugging and Q&A.

## 1. Hierarchical Context Pruning

1. **System Core (Static Prefix):** Invariant architectural guidelines and output JSON schemas (cached with 98%+ hit rate).
2. **Repository Topology Map:** File tree outline, high-level module signatures, and import relationships.
3. **Target Chunk Focus:** Sliced AST context specifically containing definitions, immediate caller methods, and active diffs.

## 2. Dynamic Context Compaction

- Strips non-semantic formatting, comments, and dead whitespace from third-party dependency headers before prompt assembly.
- Implements reciprocal rank fusion (RRF) between lexical BM25 code search and dense vector embeddings to minimize irrelevant tokens.
