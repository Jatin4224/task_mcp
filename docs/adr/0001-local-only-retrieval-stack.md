---
status: accepted
---

# Local-only retrieval stack: LanceDB + local MiniLM embeddings

Document search runs entirely on the reviewer's machine: chunks live in an embedded, file-based LanceDB store (one folder per company, every row tagged with `company_id`), and embeddings come from `all-MiniLM-L6-v2` running locally through `@huggingface/transformers`. We chose this because the submission is judged first on whether a stranger can run it from the README ("It works", 30 of 100 points), and every account, API key or Docker requirement is another way for that to fail. With about 150 chunks, a hosted service gives no performance benefit to make up for the extra setup.

## Considered options

- **Neon (Postgres + pgvector)**: the best production shape, with one database for chunks, invoices and follow-ups and row-level company isolation. Rejected for now because the reviewer would need an account and connection string, or Docker. It's the documented next step.
- **Pinecone**: needs an account and key; overkill at this size.
- **Plain JSON file + hand-written cosine similarity**: works at this size but re-implements a vector store. Kept only as a fallback behind the same `vectorStore` interface if LanceDB's native binary fails to install.
- **Hosted embeddings (e.g. OpenAI `text-embedding-3-small`)**: slightly better quality, but the reviewer would need a key.

## Consequences

- The first `npm run setup` downloads the MiniLM model (about 90 MB, full-precision ONNX; Q58) once into `.cache/models/`; after that everything works offline.
- MiniLM truncates input at about 256 tokens, which is why chunks are capped at about 180 words.
- Retrieval quality is a little lower than with hosted models; this is checked with `npm run eval` and the `MIN_RELEVANCE` threshold.
- Moving to Postgres later means a new `vectorStore` implementation and re-running ingest. The tools don't change.
