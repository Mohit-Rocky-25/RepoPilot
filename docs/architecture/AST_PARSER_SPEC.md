# Multi-Language AST Parsing & Symbol Indexing Specification

This RFC outlines the incremental Abstract Syntax Tree (AST) extraction and symbol table generation pipeline in RepoPilot.

## 1. Tree-Sitter Parser Integration

RepoPilot leverages WebAssembly-compiled Tree-Sitter grammars for high-throughput language parsing:
- **Supported Grammars:** TypeScript/JavaScript, Python, Rust, Go, Java, C++, and C#.
- **Incremental Reparsing:** Utilizing byte-level edit diffs to recalculate AST node subtrees in $\mathcal{O}(\Delta \text{lines})$ without full file re-tokenization.

## 2. Symbol Resolution Pipeline

1. **Definition Extraction:** Identifies classes, interfaces, traits, functions, and top-level constants.
2. **Reference Linking:** Resolves call-site references against scoped import declarations.
3. **Index Storage:** Compact inverted symbol index keyed by canonical module identifier and symbol signature.
