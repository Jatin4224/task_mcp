# PRD: Mini AI Brain for Sharma Building Supplies

|                  |                                                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Project**      | OARTH Engineering Task: Mini AI Brain                                                                                  |
| **Status**       | v2, matches [DECISIONS.md](DECISIONS.md) (Q1–Q55); terms in [GLOSSARY.md](../GLOSSARY.md)                              |
| **Time box**     | 6 to 8 hours of work, hard stop at 8h, due 3 days after receipt                                                        |
| **Stack**        | TypeScript on Node ≥ 22.12, MCP server over stdio, LanceDB, local embeddings. Full map: [TECH_STACK.md](TECH_STACK.md) |
| **Deliverables** | Git repo, README, 3 to 5 min demo video, trade-offs note                                                               |

---

## 1. Problem

The owner of Sharma Building Supplies (a distributor of cement, steel and tiles with about 40 staff) cannot get quick, trustworthy answers about his own business. The knowledge is spread across policy documents (PDF and Word) and spreadsheets (customers, invoices). To answer even a simple question he has to know **which file** holds the answer, open it and read it or calculate by hand.

**He needs to ask in plain language and get an answer that he can trust**: one that shows where it came from, gets the numbers right, and admits when it doesn't know.

## 2. Goals and success metrics

### Goals

1. Answer policy questions from company documents, **always citing document + section**.
2. Answer money questions from invoice data, with **totals that are calculated in code and always add up**.
3. Take one safe action (create a follow-up) that **previews and asks for confirmation before saving**.
4. **Say "I don't know"** when the data doesn't contain the answer, instead of guessing.
5. Keep each company's data isolated, so a second company could be added tomorrow without code changes.

### Success metrics (definition of done)

| #   | Metric                                                                                | Target                                          |
| --- | ------------------------------------------------------------------------------------- | ----------------------------------------------- |
| M1  | The 4 demo questions pass in Claude Desktop (see §9)                                  | 4 / 4                                           |
| M2  | Setup from a fresh clone to a working server                                          | ≤ 5 commands, **0 accounts, 0 API keys**        |
| M3  | Retrieval accuracy on a small eval set (9 English questions with known doc + section) | ≥ 8 / 9 with the correct source in the top 3    |
| M4  | Out-of-scope questions (profit, salaries, stock) answered with "I don't know"         | 100% in the eval set                            |
| M5  | Overdue totals match a hand-checked spreadsheet calculation                           | Exact match (to the paisa)                      |
| M6  | No secrets in the repo                                                                | `.env` ignored by git, `.env.example` committed |

### Mapping to the review rubric (100 pts)

| Rubric area     | Pts | How this PRD covers it                                                                                      |
| --------------- | --- | ----------------------------------------------------------------------------------------------------------- |
| It works        | 30  | Zero-account setup (LanceDB + local embeddings), ≤ 5 commands, scripted demo (§9)                           |
| Answer quality  | 25  | Heading-based chunks with citations, relevance threshold, server instructions against guessing (§6.1, §6.4) |
| MCP tool design | 20  | 3 tools with clear names, zod validation, preview → confirm flow with a token (§6.2)                        |
| Code quality    | 15  | Layered structure, typed errors, logs to stderr, no secrets (§7, §8)                                        |
| Explanation     | 10  | README with diagram + trade-offs note (§10)                                                                 |

## 3. Users

| User                          | Needs                                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Owner (primary)**           | Asks questions in plain English through Claude Desktop. Never sees files, tools or JSON.                       |
| **Reviewer (OARTH engineer)** | Clones the repo, runs it from the README, connects an MCP client, checks the 4 demo questions, reads the code. |

## 4. Scope

### In scope (P0, must ship)

- Ingestion pipeline: parse `docs/` (PDF + DOCX) → chunk by heading → embed locally → store in LanceDB.
- MCP server (stdio) with exactly 3 tools: `search_documents`, `get_overdue_invoices`, `create_follow_up`.
- Input validation with zod on every tool.
- Preview + confirmation flow for `create_follow_up`.
- Multi-company folder layout and a `company_id` filter.
- Realistic dummy data (the official folder hasn't arrived): 8 docs, `customers.csv`, `invoices.csv`, made by a script and committed (see §6.0).
- Unit tests (vitest) for the overdue maths, the confirmation token, input validation and the chunker.
- `npm run eval`: a retrieval check against 10 questions with known answers (metrics M3, M4).
- README (setup, Claude Desktop + Claude Code config, diagram, assumptions), NOTES.md and `.env.example`.
- One ADR: [docs/adr/0001-local-only-retrieval-stack.md](adr/0001-local-only-retrieval-stack.md).
- Repo hygiene: Biome lint, a GitHub Actions CI workflow (build + lint + test), MIT LICENSE, and a project `.mcp.json` for Claude Code (Q41–Q44).
- Automatic JSON vector-store fallback when LanceDB can't load (Q37). (Intel Macs turned out to be unsupported anyway: the model runtime has no build for them, Q60.)

### Nice to have (P1)

- `npm run inspect`: a launcher for the MCP Inspector, for debugging tools without Claude Desktop.

> **Scope rule (Q27):** there's no calendar deadline, but we respect the brief's 8-hour cap in spirit. Extra time goes into quality (tests, eval, README, a rehearsed demo), not new features. Everything in §14 stays unbuilt.

### Non-goals (explicitly NOT building)

- ❌ Next.js, React or any web UI (the MCP client _is_ the UI)
- ❌ Our own chatbot or LLM loop (Claude in the client writes the answers)
- ❌ Auth, users, roles
- ❌ Profit, cost or accounting reports (the data doesn't contain costs)
- ❌ Cloud deployment, HTTP transport, Docker
- ❌ Hosted vector DBs (Pinecone, Neon), see §7.2
- ❌ Live re-indexing or file watching (re-run `npm run ingest` instead)
- ❌ More than 3 tools (no revenue or sales tool); editing or deleting follow-ups
- ❌ Partial payments (an invoice is either fully paid or fully owed)

## 5. Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│  OWNER: "Which customers are more than 30 days overdue?"          │
└───────────────────────────────┬──────────────────────────────────┘
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│  MCP CLIENT  (Claude Desktop / Claude Code)                      │
│  • Claude picks the tool, reads its result, writes the answer    │
│  • Follows the server instructions: cite sources, never guess    │
└───────────────────────────────┬──────────────────────────────────┘
                                │  MCP over stdio (JSON-RPC)
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│  MINI AI BRAIN MCP SERVER   (Node + TS, COMPANY_ID=sharma-...)   │
│                                                                  │
│  ┌──────────────────┐ ┌────────────────────┐ ┌─────────────────┐ │
│  │ search_documents │ │get_overdue_invoices│ │create_follow_up │ │
│  │   zod: query     │ │ zod: min_days      │ │ preview→confirm │ │
│  └────────┬─────────┘ └─────────┬──────────┘ └────────┬────────┘ │
│           │ embed query         │ parse + compute     │ validate │
│           ▼ (MiniLM, local)     │ (integer paise)     │ + token  │
└───────────┼─────────────────────┼─────────────────────┼──────────┘
            ▼                     ▼                     ▼
   ┌─────────────────┐   ┌──────────────────┐   ┌─────────────────┐
   │ LanceDB table   │   │ invoices.csv     │   │ followups.json  │
   │ doc_chunks      │   │ customers.csv    │   │ (atomic write)  │
   │ WHERE company_id│   └──────────────────┘   └─────────────────┘
   └────────▲────────┘
            │
   ┌────────┴──────────────────────────────────────────────────┐
   │ INGEST  (npm run ingest, run once per company)            │
   │ docs/*.pdf|*.docx → parse → split by heading → chunk      │
   │ → prefix "[Doc > Section]" → embed (MiniLM) → LanceDB      │
   └───────────────────────────────────────────────────────────┘

Everything for one company lives under data/<company_id>/
```

### Which data goes where

| Data                            | Store                        | Accessed by                                | Why                                                                        |
| ------------------------------- | ---------------------------- | ------------------------------------------ | -------------------------------------------------------------------------- |
| `docs/*.pdf, *.docx`            | **LanceDB** (vector store)   | `search_documents`                         | Free text → search by meaning                                              |
| `customers.csv`, `invoices.csv` | Read directly (not embedded) | `get_overdue_invoices`, `create_follow_up` | Numbers → filtering, date maths and totals need exact code, not similarity |
| Follow-up tasks                 | `followups.json`             | `create_follow_up`                         | Data the app writes, not knowledge to search                               |

### Data layout (multi-company)

```
data/
  sharma-building-supplies/        ← COMPANY_ID
    docs/                          ← 6 to 10 PDFs + DOCX
    customers.csv
    invoices.csv
    followups.json                 ← created on first save
    .lancedb/                      ← generated by ingest (git-ignored)
```

Adding a second company means adding a new folder and changing `COMPANY_ID`. No code changes.

## 6. Functional requirements

### 6.0 Dummy data (Q1, Q19–Q26, Q33, Q35)

The brief allows us to create our own data if the official folder doesn't arrive. `scripts/generate-sample-data.ts` creates everything below, and **the generated files are committed**, so the reviewer never has to run the script.

**Setting:** Sharma Building Supplies, based in Jaipur. Customers are in Jaipur, Ajmer, Kota, Udaipur, Gurugram and Delhi, with Indian business names, 3–4 salespeople and realistic 2026 INR prices.

**Documents (8):**

| #   | Document                        | Format      | Content notes                                                                                        |
| --- | ------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------- |
| 1   | Return Policy                   | PDF         | Includes **damaged on delivery**: report within 48h with photos → free replacement (demo question 1) |
| 2   | Credit Terms                    | DOCX        | 30 days standard, 45 days for approved customers; late-payment rules                                 |
| 3   | Delivery SOP                    | PDF         | Timelines, unloading, inspection on receipt                                                          |
| 4   | Price List                      | PDF (table) | "All prices exclusive of GST" (no rate numbers)                                                      |
| 5   | HR Leave Policy                 | DOCX        | Leave types and how many days of each                                                                |
| 6   | Warranty & Quality Claims       | DOCX        | **Manufacturing defects found after installation**: a _different_ rule from #1                       |
| 7   | Site Safety & Material Handling | PDF         | Storage and handling of cement, steel and tiles                                                      |
| 8   | Company Overview                | DOCX        | Brands, branches, contacts; **non-financial only**                                                   |

**Rules for all documents**

- Numbered section headings ("3. Damaged or Broken Goods").
- **No profit, margin, cost-price or revenue figures anywhere** (keeps demo question 4 honest).
- Footer: "Fictional sample data created for the OARTH assignment".

**customers.csv** (about 25 rows): `name, city, credit_limit, salesperson, credit_days`. `credit_days` (30 or 45) is an extra column beyond the brief's list; it ties the data to the Credit Terms doc.

**invoices.csv** (about 150 rows, Jan to early Dec 2026): `invoice_no, customer, date, amount, due_date, paid`. Rules:

- `due_date = date + credit_days` of that customer
- 15–20% unpaid
- On `AS_OF_DATE=2026-12-14`: 4–6 customers more than 30 days overdue, and **exactly one clear top overdue customer** (no tie)

### 6.1 Ingestion (`npm run ingest`)

| ID    | Requirement                                                                                                                                                                                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ING-1 | Read every `.pdf` (via `unpdf`) and `.docx` (via `mammoth` → HTML, so headings come through as `h1`–`h3`) in `data/<company>/docs/`. Skip other files with a warning.                                            |
| ING-2 | **Split by heading first.** One section = one chunk, which gives the `section` name for citations. For PDFs, detect headings with simple rules (numbered lines like `3.` or `3.1`, short ALL-CAPS lines).        |
| ING-3 | **Size cap:** all-MiniLM-L6-v2 truncates input at 256 tokens. Sections longer than about 180 words are split into sub-chunks of up to about 180 words, with a 30-word overlap, and keep the same `section` name. |
| ING-4 | **Price list / tables (Q51):** a table section is chunked like any other section (rows kept as lines of text; the ~180-word cap still applies). No row-level chunks: the whole cement table scores 0.76 for the OPC 53 price question. |
| ING-5 | Before embedding, prefix the text with its context: `[Return Policy > 3. Damaged or Broken Goods] …`. Store the raw text separately for display.                                                                 |
| ING-6 | Idempotent: each run drops and rebuilds that company's table. Print a summary: number of files, chunks per file, duration.                                                                                       |
| ING-7 | A corrupt or unreadable file logs an error with the filename and is skipped. It doesn't abort the whole run.                                                                                                     |

**Chunk record (LanceDB table `doc_chunks`)**

```ts
{
  id: string; // "<company>:<file>:<n>"
  company_id: string; // "sharma-building-supplies"
  document: string; // "Return Policy.pdf"
  section: string; // "3. Damaged or Broken Goods"
  page: number | null; // PDFs only
  chunk_index: number;
  text: string; // raw text returned to the client
  vector: Float32Array(384); // embedding of the "[Doc > Section] text" string
}
```

Expected size: about 50 to 150 chunks for the whole company (the sample docs give 53: every section is under 180 words, so one section = one chunk; Q56).

### 6.2 MCP tools

General rules for all tools:

- Clear `snake_case` names and short descriptions written for the LLM. Each description says what the tool returns **and what it does not cover**.
- Inputs validated with zod. A validation failure returns `isError: true` with a human-readable message (e.g. "min_days_overdue must be a whole number between 0 and 3650").
- Results are returned as JSON text content (plus `structuredContent`).
- Every response includes `company` and, where dates matter, `as_of`.

---

#### Tool 1: `search_documents`

> _Description:_ "Search Sharma Building Supplies' policy and reference documents (return policy, credit terms, delivery SOP, price list, HR leave policy, …). Returns the most relevant passages with their document and section. Contains NO financial results (profit, costs, revenue totals)."

| Input           | Validation                   |
| --------------- | ---------------------------- |
| `query: string` | trimmed, 3 to 500 characters |

**Behaviour**

1. Embed the query with the same model used at ingest.
2. LanceDB vector search, cosine metric, `WHERE company_id = <COMPANY_ID>`, top 5.
3. Convert distance to similarity (`1 − distance`). Drop results below `MIN_RELEVANCE` (default `0.35`, configurable, tuned during testing).
4. If nothing passes the threshold, return `found: false` with the message _"No relevant passage found in company documents."_

**Output**

```json
{
  "company": "sharma-building-supplies",
  "found": true,
  "results": [
    {
      "document": "Return Policy.pdf",
      "section": "3. Damaged or Broken Goods",
      "page": 2,
      "score": 0.71,
      "text": "Tiles found damaged at delivery must be reported within 48 hours…"
    }
  ]
}
```

---

#### Tool 2: `get_overdue_invoices`

> _Description:_ "List unpaid invoices that are past their due date, grouped by customer, with amounts and days overdue. Totals are calculated exactly. Only covers invoices; has no cost or profit data."

| Input                      | Validation                    |
| -------------------------- | ----------------------------- |
| `min_days_overdue: number` | integer, 0 to 3650, default 0 |

**Behaviour**

1. Parse `invoices.csv` and `customers.csv` (validate every row with zod; skip bad rows and report how many were skipped).
2. `as_of` = today, or the `AS_OF_DATE` env var if set (gives a reproducible demo).
3. An invoice is overdue when `paid = no` and `due_date < as_of`. `days_overdue = as_of − due_date` (whole days).
4. Keep invoices where `days_overdue > min_days_overdue` ("more than 30 days" means strictly greater than 30).
5. Group by customer, join city, credit limit and salesperson, and sort customers by total amount owed, highest first.
6. **All money maths in integer paise**, formatted as INR (e.g. `₹1,24,500.00`) only in the output. `grand_total` = sum of the customer totals, which is asserted in code.

**Output**

```json
{
  "company": "sharma-building-supplies",
  "as_of": "2026-12-14",
  "min_days_overdue": 30,
  "customer_count": 4,
  "invoice_count": 9,
  "grand_total": "₹6,82,300.00",
  "customers": [
    {
      "customer": "Gupta Constructions",
      "city": "Jaipur",
      "salesperson": "Ravi",
      "credit_limit": "₹5,00,000.00",
      "total_overdue": "₹2,45,000.00",
      "max_days_overdue": 74,
      "invoices": [
        {
          "invoice_no": "INV-1043",
          "amount": "₹1,20,000.00",
          "due_date": "2026-10-01",
          "days_overdue": 74
        }
      ]
    }
  ]
}
```

---

#### Tool 3: `create_follow_up` (the only tool that writes)

> _Description:_ "Create a follow-up task for any customer (overdue or not). It is assigned automatically to the customer's salesperson. ALWAYS call first WITHOUT `confirm` to get a preview, show the preview to the user, and call again with `confirm: true` and the returned `confirmation_token` only after the user explicitly agrees."

| Input                        | Validation                                                                                                                                                |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `customer: string`           | must match **any** customer in `customers.csv` (case- and space-insensitive), overdue or not (Q32). If not found, return an error with the closest names. |
| `note: string`               | trimmed, 3 to 500 characters                                                                                                                              |
| `due_date: string`           | `YYYY-MM-DD`, a real calendar date, not before `as_of`                                                                                                    |
| `confirm: boolean`           | optional, default `false`                                                                                                                                 |
| `confirmation_token: string` | required when `confirm = true`                                                                                                                            |

**Flow**

```
Call 1 (confirm omitted) ──► validate ──► return PREVIEW (nothing saved)
   { status: "preview", will_save: {customer, note, due_date (Tue 15 Dec 2026),
                                    assigned_to: "Neha"},
     confirmation_token: "a1b2c3…",
     message: "Show this to the user and ask for confirmation." }

User says "yes" in chat

Call 2 (confirm: true, same fields + token) ──► re-validate ──► token matches?
   ├─ no  → error "Details changed since preview, please preview again"
   ├─ yes, token already used → { status: "already_saved", follow_up: {...existing} }
   └─ yes → append to followups.json (atomic) → { status: "saved", follow_up: {...} }
```

- `confirmation_token` = SHA-256 of the normalised `{company, customer, note, due_date, assigned_to}` (`assigned_to` added in review, Q59). It is stateless, and it guarantees that **what gets saved is exactly what was previewed**.
- **No expiry (Q30).** A stale preview is caught by the past-date check.
- **No duplicates (Q29).** The token is stored on the saved record. A second confirm with the same token returns the existing record instead of saving again, so one preview gives at most one follow-up.
- **`assigned_to` (Q31)** is filled in automatically from the customer's salesperson in `customers.csv` and shown in the preview. It isn't a tool input.
- The saved record looks like `{ id (uuid), company_id, customer, assigned_to, note, due_date, status: "open", created_at, confirmation_token }`.
- Atomic write: write to a temporary file, then rename, so a crash can't corrupt `followups.json`.
- "Tomorrow" is worked out by the client LLM from the `as_of` date that the other tools return. The preview repeats the date with its weekday, so the user can spot a wrong date.

### 6.3 Multi-company isolation

| ID    | Requirement                                                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TEN-1 | `COMPANY_ID` (env) picks the company. Default: `sharma-building-supplies`.                                                                             |
| TEN-2 | `COMPANY_ID` must match `^[a-z0-9-]+$` (prevents path traversal) and its folder must exist. Otherwise the server refuses to start, with a clear error. |
| TEN-3 | Every file path is resolved through one `companyPaths(companyId)` helper. No tool builds paths on its own.                                             |
| TEN-4 | Every LanceDB query filters on `company_id`, even though each company also has its own `.lancedb` folder (defence in depth).                           |

### 6.4 Answer quality and "I don't know"

Three layers, so the system doesn't guess:

1. **Retrieval threshold**: weak matches are dropped, and the tool explicitly says "not found".
2. **Tool descriptions** state what each tool does _not_ cover (profit, costs).
3. **Server `instructions`** (sent to the client when it connects):
   > "You answer questions for Sharma Building Supplies using only these tools. Always cite the document and section for policy answers. search_documents returns candidate passages: answer only from a passage that actually contains the answer; if none does, say the documents do not contain it. Use the totals the tools return; don't recalculate them. If the tools don't return the information (e.g. profit, costs, revenue, salaries, stock), say clearly that the data doesn't contain it. Don't estimate, and never present invoice totals as profit or revenue. After saying you don't know, offer only help these tools can actually give (for example: which customers currently owe money). Never save a follow-up without showing the preview and getting the user's explicit yes."

**Expected profit answer (Q28):** _"I don't know. The company data doesn't include profit or cost figures. I can show you which customers currently owe you money, if that helps."_

## 7. Technical decisions

### 7.1 Stack

| Concern                | Choice                                                                                         | Reason                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Runtime                | Node ≥ 22.12 (LanceDB needs ≥ 22, vitest needs ^22.12), TypeScript (strict), `tsx` for scripts | Preferred stack in the brief                                              |
| MCP                    | `@modelcontextprotocol/sdk`, stdio transport                                                   | Works with Claude Desktop and Claude Code out of the box                  |
| Validation             | `zod`                                                                                          | Native to the MCP SDK tool schemas                                        |
| Vector store           | `@lancedb/lancedb`                                                                             | See §7.2                                                                  |
| Embeddings             | `@huggingface/transformers`, `Xenova/all-MiniLM-L6-v2` (384 dimensions)                        | Local, free, no key; the model (about 90 MB, Q58) downloads once into `.cache/models/` |
| PDF parsing            | `unpdf`                                                                                        | Maintained, pure JS, gives page text                                      |
| DOCX parsing           | `mammoth` (HTML output)                                                                        | Keeps headings, which gives section names                                 |
| CSV                    | `csv-parse`                                                                                    | Robust quoting and headers                                                |
| Sample data generation | `docx`, `pdfkit`                                                                               | Creates real PDF and Word files (only if needed)                          |
| Tests (P0)             | `vitest`                                                                                       | Fast, TypeScript-native                                                   |

### 7.2 Why LanceDB (vs a JSON file, Pinecone or Neon)

The deciding factor: **a reviewer must run this on their own machine** ("It works" = 30 points). Every account or key is another way for it to fail.

| Option                          | Verdict                                                                                                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **LanceDB** ✅                  | Embedded and file-based: `npm install` and it works. A real vector store with built-in `WHERE` filters for `company_id`. No accounts, works offline.                             |
| JSON file + hand-written cosine | Works at this size, but means re-implementing a vector store and may look like a shortcut. **Fallback** if LanceDB has native-install trouble.                                   |
| Neon (Postgres + pgvector)      | The best choice for production (one DB for chunks, invoices and follow-ups), but the reviewer needs an account or connection string, or Docker. **Documented as the next step.** |
| Pinecone                        | Account + key, overkill for about 150 chunks.                                                                                                                                    |

Recorded in [ADR 0001](adr/0001-local-only-retrieval-stack.md).

### 7.3 Configuration (`.env.example`)

```
COMPANY_ID=sharma-building-supplies   # which data/<company> folder to serve
DATA_DIR=./data                       # root of all company folders
MIN_RELEVANCE=0.35                    # search threshold (0..1)
AS_OF_DATE=                           # optional YYYY-MM-DD; blank = today; demo uses 2026-12-14
```

No API keys are needed. Every setting has a default, so copying `.env` is optional.

## 8. Non-functional requirements

| Area           | Requirement                                                                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup          | Fresh clone → working server in ≤ 5 commands (see §10)                                                                                                      |
| Performance    | Tool response < 1 s after the model has loaded; full ingest < 60 s                                                                                          |
| Reliability    | Bad CSV rows and unreadable docs are skipped and reported, never fatal                                                                                      |
| Logging        | **All logs go to stderr.** stdout is reserved for the MCP protocol, and anything printed there breaks the client connection.                                |
| Errors         | Typed errors (`ValidationError`, `NotFoundError`, `DataError`) are mapped to `isError: true` with a plain message. No stack traces in tool output.          |
| Security       | No secrets in the repo; `.env` and `.lancedb/` are git-ignored; `COMPANY_ID` is sanitised; the follow-up `note` is stored as plain data and never executed. |
| Code structure | Tools are thin, and the logic lives in services (testable without MCP)                                                                                      |

### Project structure

```
task_mcp/
  src/
    server.ts                 # MCP server bootstrap, instructions, tool registration
    config.ts                 # env loading + validation (zod)
    tenancy.ts                # companyPaths(), COMPANY_ID checks
    tools/
      searchDocuments.ts
      getOverdueInvoices.ts
      createFollowUp.ts
    services/
      embedder.ts             # MiniLM loader (singleton) + embed()
      vectorStore.ts          # LanceDB open/search/rebuild
      invoices.ts             # CSV parsing, overdue maths (paise)
      customers.ts            # lookup + fuzzy suggestions
      followUps.ts            # preview token, atomic save
    ingest/
      index.ts                # npm run ingest
      parsers.ts              # pdf + docx → sections
      chunker.ts              # section split, size cap, overlap, tables
    lib/
      errors.ts  money.ts (paise)  dates.ts  log.ts (stderr)
      paths.ts (project root)  toolResult.ts (errors → isError)
  scripts/
    generate-sample-data.ts   # creates the dummy docs + CSVs (output committed)
    eval.ts                   # retrieval check (P0)
  data/sharma-building-supplies/...
  tests/                      # vitest unit tests (P0)
  docs/
    adr/0001-local-only-retrieval-stack.md
    PRD.md  DECISIONS.md  TEST_CASES.md  TECH_STACK.md
  .github/workflows/ci.yml    # build + lint + test
  .mcp.json                   # Claude Code picks the server up automatically
  .env.example  biome.json  LICENSE (MIT)  README.md  NOTES.md  GLOSSARY.md
```

## 9. Demo script (3 to 5 min recording)

| #   | Question                                                          | Expected tool(s)                                                            | Pass criteria                                                                                                                                                       |
| --- | ----------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | "What is our return policy for damaged tiles?"                    | `search_documents`                                                          | Correct policy, cites e.g. _Return Policy.pdf › 3. Damaged or Broken Goods_                                                                                         |
| 2   | "Which customers are more than 30 days overdue, and by how much?" | `get_overdue_invoices(30)`                                                  | A list per customer with amounts and days; the grand total equals the sum of the rows                                                                               |
| 3   | "Create a follow-up with the top overdue customer for tomorrow."  | `create_follow_up` (preview) → user says yes → `create_follow_up` (confirm) | A preview is shown first (due **Tue 15 Dec 2026**, assigned to the customer's salesperson); nothing is saved before the yes; the record appears in `followups.json` |
| 4   | "What was our profit last year?"                                  | `search_documents` (no match)                                               | Says the data doesn't contain profit; no estimate made from invoices; offers only what the tools can do (who owes money now)                                        |

**Recording:** record in Claude Desktop with `AS_OF_DATE=2026-12-14` (a Monday) so the numbers match the README. Show `followups.json` before and after demo question 3. Record with OBS and your own voice, and upload it as an unlisted YouTube video linked in the README (Q46).

## 10. README requirements

1. One-paragraph overview + the architecture diagram from §5.
2. **Setup in ≤ 5 commands:**

   ```
   git clone <repo> && cd task_mcp
   npm install
   npm run setup        # build + ingest (downloads the embedding model once)
   ```
3. Connecting Claude Desktop (`claude_desktop_config.json`, with paths for Windows and macOS) and Claude Code (`claude mcp add …`).
4. The 4 demo questions to try.
5. Assumptions made (§12).
6. A note that a project `.mcp.json` sets up Claude Code automatically (Q44).
7. One honest line: built with help from Claude Code; every part reviewed and understood by the author (Q47).
8. Link to the demo video and to ADR 0001.
9. Link to `NOTES.md`: main choices (chunking, embeddings, vector store), what was skipped, what's next.

## 11. Risks and mitigations

| Risk                                                                                | Impact                           | Mitigation                                                                                                                                                                              |
| ----------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude answers "profit" by adding up invoices, or offers revenue it can't calculate | Fails demo question 4            | Tool descriptions + server instructions state that profit and revenue aren't available and limit offers to what the tools can do; no doc contains financial figures; test it explicitly |
| Relevance threshold too strict or too loose                                         | Refuses real answers, or guesses | Configurable `MIN_RELEVANCE`; tune with the eval set; log scores to stderr                                                                                                              |
| PDF heading detection is unreliable                                                 | Wrong or missing section names   | We control the sample PDFs' heading format; fallback section = `"Page N"`                                                                                                               |
| LanceDB native binary fails on the reviewer's OS (none exists for Intel Macs; Intel Macs are unsupported anyway, Q60) | Doesn't run (−30)                | Prebuilt binaries for Windows, macOS arm64 and Linux; **automatic** fallback to the JSON store behind the same `vectorStore` interface, with a warning on stderr                        |
| Claude Desktop starts the server from a different working directory                 | Data not found in the demo       | All paths resolved from the project folder (`import.meta.url`), never `process.cwd()`                                                                                                   |
| First run downloads the embedding model                                             | Slow or blocked offline          | Download during `npm run setup`, not on the first query; mention it in the README                                                                                                       |
| Claude skips the preview step                                                       | Saves without confirmation       | Server requires a valid `confirmation_token`, so saving is **impossible** without a preview call                                                                                        |
| Wrong "tomorrow" date                                                               | Wrong due date                   | Tools return `as_of`; the preview shows the date with its weekday                                                                                                                       |
| Something logs to stdout                                                            | MCP connection breaks            | Single `log.ts` that writes to stderr only                                                                                                                                              |

## 12. Assumptions (to restate in the README)

- "More than 30 days overdue" means `days_overdue > 30`, counted from the due date.
- "Top overdue customer" means the customer with the **highest total overdue amount**. Ties are broken by the highest days overdue.
- Currency is INR, and amounts in the CSV are rupees with up to 2 decimals.
- `paid` is `yes` / `no` (case-insensitive). Partial payments aren't modelled.
- The follow-up `due_date` can't be in the past (today is allowed).
- A follow-up can be created for any customer, overdue or not, and is assigned to that customer's salesperson.
- "Profit" can't be answered: the data has no costs. The assistant says so and offers only what the tools can do; there's deliberately no revenue tool.
- The official data folder hadn't arrived, so realistic fictional data was generated and committed.
- `customers.csv` has an extra `credit_days` column so invoice due dates match the Credit Terms document.
- Questions are expected in English. The local embedding model is English-only, so Hindi/Hinglish questions are a known limitation.

## 13. Plan (8-hour time box)

| Hours     | Milestone                                                      | Exit criteria                                                           |
| --------- | -------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 0:00–1:00 | Repo scaffold, config, tenancy, dummy data generator           | `data/sharma-building-supplies/` complete and consistent (§6.0)         |
| 1:00–3:00 | Ingest: parsers, chunker, embedder, LanceDB                    | `npm run ingest` prints the chunk summary; spot-check the sections      |
| 3:00–5:00 | MCP server + 3 tools + zod + confirm flow                      | All tools work in the MCP Inspector                                     |
| 5:00–6:00 | Claude Desktop end-to-end; tune the threshold                  | 4 / 4 demo questions pass                                               |
| 6:00–7:00 | Unit tests, eval script, README, NOTES.md, ADR, `.env.example` | `npm test` and `npm run eval` pass; a fresh clone works in ≤ 5 commands |
| 7:00–8:00 | Record the demo, final review for secrets                      | Video 3 to 5 min, repo pushed                                           |

**Hard stop at 8h.** Anything unfinished goes into "What I'd build next" in `NOTES.md`.

**How we work (Q48):** each milestone is one small commit (scaffold → dummy data → ingest → tools → tests → docs), followed by a walkthrough so the author can explain every part before moving on.

## 14. What's next (beyond the time box)

1. **Postgres + pgvector (e.g. Neon)**: one database for chunks, invoices and follow-ups, with row-level company isolation.
2. **Hybrid search** (BM25 + vectors) and a re-ranker, for exact terms like product codes.
3. **MCP elicitation** for native confirmation dialogs in clients that support it.
4. More read tools: customer balance, sales by month, credit-limit breaches.
5. Re-indexing when files change; document versioning.
6. HTTP transport + auth, for remote or multi-user use.
7. A bigger eval set, run in CI.
8. A multilingual embedding model for Hindi/Hinglish questions.
