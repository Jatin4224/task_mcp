# Technology Stack: Mini AI Brain

The full technology map for [PRD.md](PRD.md). Versions were checked against the npm registry on **2026-12-14**; `package-lock.json` pins exact versions.

## 1. The stack at a glance

```
┌────────────────────────────────────────────────────────────────────┐
│ CLIENT (not ours)   Claude Desktop  /  Claude Code                 │
│                     └─ Claude = the LLM that picks tools & answers │
├──────────────────────────── MCP over stdio ────────────────────────┤
│ PROTOCOL            @modelcontextprotocol/sdk  (McpServer + stdio) │
│ VALIDATION          zod (tool input schemas, CSV rows, env)        │
├────────────────────────────────────────────────────────────────────┤
│ TOOLS               search_documents │ get_overdue_invoices │      │
│                     create_follow_up                               │
├────────────────────────────────────────────────────────────────────┤
│ SERVICES            embedder │ vectorStore │ invoices │ customers │ │
│                     followUps                                      │
├────────────────────────────────────────────────────────────────────┤
│ AI / SEARCH         @huggingface/transformers → all-MiniLM-L6-v2   │
│                     @lancedb/lancedb (+ apache-arrow)              │
│ PARSING             unpdf (PDF) · mammoth + node-html-parser (DOCX)│
│                     csv-parse (CSV)                                │
│ NODE BUILT-INS      node:crypto (SHA-256, randomUUID) · node:fs    │
│                     Intl.NumberFormat('en-IN') · loadEnvFile       │
├────────────────────────────────────────────────────────────────────┤
│ RUNTIME             Node.js ≥ 22.12 · TypeScript (strict, ESM)     │
├────────────────────────────────────────────────────────────────────┤
│ STORAGE (local)     data/<company>/.lancedb/  (vectors)            │
│                     data/<company>/*.csv      (read-only records)  │
│                     data/<company>/followups.json  (writes)        │
└────────────────────────────────────────────────────────────────────┘
```

## 2. Runtime and language

| Item            | Choice                                                              | Why                                                                                                                                     |
| --------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime         | **Node.js ≥ 22.12**                                                 | `@lancedb/lancedb` needs Node ≥ 22 and `vitest` needs ^22.12. ⚠️ This corrects the earlier "Node 20+". Your machine has **v22.18.0** ✅ |
| Language        | **TypeScript 7.0** (`strict: true`)                                 | Preferred by the brief; strict typing catches bugs in the money and date logic                                                          |
| Module system   | **ESM** (`"type": "module"`, `module`/`moduleResolution: NodeNext`) | The MCP SDK and transformers.js are ESM-first                                                                                           |
| Package manager | **npm 10** (you have 10.9.3)                                        | The reviewer already has it (Q15)                                                                                                       |
| `engines`       | `"node": ">=22.12"`                                                 | npm warns early on an older Node                                                                                                        |

## 3. Runtime dependencies (`dependencies`)

| Package                     | Version                        | Used in                                | Purpose                                                                         | Rejected alternative                                   |
| --------------------------- | ------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `@modelcontextprotocol/sdk` | ^1.32                          | `server.ts`, `tools/*`                 | MCP server, tool registration, stdio transport, server `instructions`           | Hand-written JSON-RPC (pointless)                      |
| `zod`                       | ^4.6                           | tools, `config.ts`, CSV parsing        | Validated tool inputs (the SDK accepts zod ^3.25 or ^4), CSV row and env checks | Joi / manual checks (not native to the SDK)            |
| `@lancedb/lancedb`          | ^0.42                          | `services/vectorStore.ts`              | Embedded vector store, cosine search, `WHERE company_id` filter                 | Neon, Pinecone, JSON (see ADR 0001)                    |
| `apache-arrow`              | ^21 (LanceDB needs `>=15 <22`) | `vectorStore.ts`                       | Required peer of LanceDB (table schema)                                         | n/a                                                    |
| `@huggingface/transformers` | ^4.3                           | `services/embedder.ts`                 | Runs `Xenova/all-MiniLM-L6-v2` locally (384-dim, mean pooling, normalised)      | OpenAI embeddings (needs a key)                        |
| `unpdf`                     | ^3.1                           | `ingest/parsers.ts`                    | PDF → text per page                                                             | `pdf-parse` (unmaintained), `pdfjs-dist` (lower-level) |
| `mammoth`                   | ^1.13                          | `ingest/parsers.ts`                    | DOCX → HTML that keeps `h1`–`h3` headings                                       | `docx4js` (heavier)                                    |
| `node-html-parser`          | ^9.0                           | `ingest/parsers.ts`                    | Reliably splits mammoth's HTML into heading sections                            | Regex over HTML (fragile)                              |
| `csv-parse`                 | ^7.0                           | `services/invoices.ts`, `customers.ts` | Robust CSV with headers and quoting                                             | `papaparse` (browser-oriented)                         |
| `fastest-levenshtein`       | ^1.0                           | `services/customers.ts`                | "Did you mean Beta Builders?" suggestions                                       | Hand-written edit distance                             |

**Covered by Node built-ins, so no package is added:**

| Need                                  | Built-in                                                             | Instead of              |
| ------------------------------------- | -------------------------------------------------------------------- | ----------------------- |
| `.env` loading                        | `process.loadEnvFile()` (wrapped so a missing `.env` is fine)        | `dotenv`                |
| Follow-up ids                         | `crypto.randomUUID()`                                                | `uuid`                  |
| Confirmation token                    | `crypto.createHash('sha256')`                                        | n/a                     |
| Indian money format (₹1,24,500.00)    | `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })` | `numeral`, `accounting` |
| Date maths (whole days, weekday name) | `Date` in UTC on `YYYY-MM-DD` strings, in `lib/dates.ts`             | `date-fns`, `dayjs`     |
| Atomic file write                     | `fs.writeFile(tmp)` + `fs.rename`                                    | `write-file-atomic`     |

## 4. Development dependencies (`devDependencies`)

| Package                           | Version                  | Purpose                                                                     |
| --------------------------------- | ------------------------ | --------------------------------------------------------------------------- |
| `typescript`                      | ^7.0                     | `tsc` builds to `dist/` and type-checks                                     |
| `tsx`                             | ^4.23                    | Runs TypeScript scripts directly (ingest, eval, data generator, dev server) |
| `vitest`                          | ^5.1                     | Unit tests (P0: overdue maths, token, validation, chunker, data checks)     |
| `@types/node`                     | ^26 (LanceDB needs ≥ 22) | Node types                                                                  |
| `docx`                            | ^9.16                    | Generator: writes the dummy `.docx` files                                   |
| `pdfkit` + `@types/pdfkit`        | ^0.21 / ^0.17            | Generator: writes the dummy `.pdf` files, including the price-list table    |
| `@modelcontextprotocol/inspector` | ^2.19                    | `npm run inspect`: call tools by hand in a browser UI (P1). Run through `npx`, not installed                  |
| `@biomejs/biome`                  | ^2.6                     | Lint + format in one tool (Q41)                                             |

The generator libraries are **dev-only**: the generated files are committed, so the running server never needs them.

## 5. `package.json` scripts

| Script          | Command                                                   | When                                                                                 |
| --------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `setup`         | `npm run build && npm run ingest`                         | Once, after `npm install` (README step 3)                                            |
| `build`         | `tsc`                                                     | Compiles `src/` → `dist/`                                                            |
| `typecheck` | `tsc -p tsconfig.check.json` | Type-checks `src/`, `scripts/` and `tests/` (tsx and vitest run TypeScript without checking types) |
| `ingest`        | `node dist/ingest/index.js`                               | Rebuilds LanceDB for `COMPANY_ID`; downloads the model on first run                  |
| `start`         | `node dist/server.js`                                     | What Claude Desktop runs                                                             |
| `dev`           | `tsx src/server.ts`                                       | Local development without building                                                   |
| `test`          | `vitest run`                                              | Unit tests                                                                           |
| `lint`          | `biome check .`                                           | Lint + format check (CI runs it too)                                                 |
| `format`        | `biome check --write .`                                   | Apply Biome's fixes and formatting                                                    |
| `eval`          | `tsx scripts/eval.ts`                                     | Retrieval check (≥ 8/9 correct source in top 3; profit-type questions find nothing; threshold sweep) |
| `smoke`         | `tsx scripts/smoke.ts`                                    | The 4 demo flows over real MCP (spawns `dist/server.js` from another folder) with the real model; local only |
| `generate-data` | `tsx scripts/generate-sample-data.ts`                     | Recreates the dummy data (the output is already committed)                           |
| `inspect`       | `npx @modelcontextprotocol/inspector node dist/server.js` | Manual tool testing                                                                  |

## 6. Configuration

| Variable        | Default                    | Read by                    | Notes                                                                  |
| --------------- | -------------------------- | -------------------------- | ---------------------------------------------------------------------- |
| `COMPANY_ID`    | `sharma-building-supplies` | `config.ts` → `tenancy.ts` | Must match `^[a-z0-9-]+$` and an existing folder                       |
| `DATA_DIR`      | `<project root>/data`      | `tenancy.ts`               | **Resolved from the project root, not the current directory** (see §8) |
| `MIN_RELEVANCE` | `0.35`                     | `searchDocuments.ts`       | 0–1                                                                    |
| `AS_OF_DATE`    | blank = today              | `lib/dates.ts`             | Demo and tests use `2026-12-14`                                        |

All of them are validated by one zod schema at startup; a bad value stops the server with a clear message on stderr. No API keys exist anywhere in the project.

## 7. How the technologies connect

**Ingest** (`npm run ingest`)

```
fs.readdir(docs/)
  ├─ .pdf  → unpdf.extractText (per page) → heading rules → sections
  └─ .docx → mammoth.convertToHtml → node-html-parser → h1–h3 sections (the level used for the numbered sections)
→ chunker.ts (≤180 words, 30-word overlap; tables chunked like any section, Q51)
→ embedder.ts: transformers pipeline('feature-extraction', MiniLM, pooling:'mean', normalize:true)
→ vectorStore.ts: lancedb.connect(data/<co>/.lancedb) → createTable('doc_chunks', mode:'overwrite')
```

**Question time** (one tool call)

```
Claude Desktop ─stdio─► McpServer ─► zod parse input
  search_documents     → embedder.embed(query) → table.search(vec).distanceType('cosine')
                         .where(company_id = …).limit(5) → keep 1−distance ≥ MIN_RELEVANCE
  get_overdue_invoices → csv-parse → zod rows → paise maths → Intl en-IN format
  create_follow_up     → customers lookup (fastest-levenshtein) → sha256 token
                         → preview | (confirm) → write tmp + rename followups.json
◄─ { content: [text JSON], structuredContent } or { isError: true }
```

**Model warm-up:** the server starts loading MiniLM at startup (not on the first question), so the first search in the demo isn't slow.

## 8. Platform and client details

**Where LanceDB has prebuilt binaries** (no compiler needed):

| OS                                 | Supported                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Windows x64 / arm64                | ✅                                                                                                           |
| macOS Apple Silicon (arm64)        | ✅                                                                                                           |
| Linux x64 / arm64 (glibc and musl) | ✅                                                                                                           |
| **macOS Intel (x64)**              | ❌ **Not supported (Q60).** No LanceDB binary (the JSON store would cover that, Q37), but onnxruntime-node, which runs the model, has no Intel-Mac build either |

**Claude Desktop on Windows:**

- Config file: `%APPDATA%\Claude\claude_desktop_config.json`
- Use the **absolute** path to `node` and to `dist\server.js`. Claude Desktop starts the server from its own working directory, so every data path must be resolved relative to the project folder (`import.meta.url`), never `process.cwd()`.

```json
{
  "mcpServers": {
    "mini-ai-brain": {
      "command": "node",
      "args": ["E:\\path\\to\\mini-ai-brain\\dist\\server.js"],
      "env": { "COMPANY_ID": "sharma-building-supplies", "AS_OF_DATE": "2026-12-14" }
    }
  }
}
```

**Claude Code:** the repo commits a project **`.mcp.json`** (Q44), so opening the folder in Claude Code offers the server automatically. Manual alternative:

```
claude mcp add mini-ai-brain -e AS_OF_DATE=2026-12-14 -- node /abs/path/mini-ai-brain/dist/server.js
```

**CI (Q42):** `.github/workflows/ci.yml` runs on Node 22 / ubuntu-latest: `npm ci` → `npm run build` → `npm run typecheck` → `npm run lint` → `npm test`. The eval script stays local, so CI never downloads the model.

**Language (Q45):** MiniLM is English-only, so questions are expected in English.

## 9. Tools on your machine (checked)

| Tool              | Version              | Status                             |
| ----------------- | -------------------- | ---------------------------------- |
| Node.js           | 22.18.0              | ✅ meets ≥ 22.12                   |
| npm               | 10.9.3               | ✅                                 |
| git               | 2.41.0               | ✅                                 |
| GitHub CLI (`gh`) | 2.106.1              | ✅ can create the repo and push    |
| Claude Desktop    | installed (this app) | ✅                                 |
| `E:\assignment`   | not a git repo yet   | ⏳ `git init` at milestone 1 (Q39) |
