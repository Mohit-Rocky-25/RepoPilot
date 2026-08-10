# Secret Scanning & Zero-Retention Token Scrubbing Specification

Security guidelines ensuring zero token leakage and automated credential scrubbing across analyzed repositories.

## 1. Automated Secret Scrubbing Filters

Before any code snippet is processed by indexing pipelines or sent to LLM context builders, it passes through regex and entropy-based credential filters:
- **Cloud Provider Credentials:** AWS (`AKIA[0-9A-Z]{16}`), Google Cloud Service Accounts, Azure Client Secrets.
- **API Keys & Webhooks:** GitHub PATs, GitLab tokens, Slack webhooks, Stripe secret keys (`sk_live_[0-9a-zA-Z]{24}`).
- **Cryptographic Keys:** RSA/EC private key blocks (`-----BEGIN (RSA|EC)? PRIVATE KEY-----`).

## 2. In-Memory Isolation

- Scrubbed tokens are replaced with synthetic redacted placeholders (`[REDACTED_API_TOKEN_HASH]`).
- Raw tokens are never logged, persisted in cache, or retained in vector embeddings.
