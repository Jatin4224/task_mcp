# Mini AI Brain

An MCP server that lets the owner of **Sharma Building Supplies** (a fictional cement, steel and tiles distributor in Jaipur) ask plain-language questions about the business from **Claude Desktop** or **Claude Code**. Policy questions are answered from the company's PDF and Word documents, with the document and section cited. Money questions are answered from the customer and invoice records, with totals calculated exactly in code. The server can also create a follow-up task, but only after showing a preview and getting an explicit yes. When the data doesn't contain the answer (profit, for example), it says so instead of guessing.

It runs entirely on your machine, with **no accounts and no API keys**.

> 🎥 **Demo video (3 min 23 s):** [watch on YouTube](https://www.youtube.com/watch?v=Xo4ZYTOEosI): the four demo questions in Claude Desktop, plus proof that the follow-up was saved.

> All company data in this repo is **fictional**, generated for the OARTH assignment (the official data folder hadn't arrived). Every document carries a footer saying so.

## Quick start

You need **Node.js 22.12 or newer** (`node -v`; Node 22 or 24 LTS recommended) and an internet connection the first time only. It runs on **Windows (x64/arm64), macOS on Apple Silicon and Linux (x64/arm64)**; Intel Macs aren't supported, because the local model runtime has no build for them.

```bash
git clone https://github.com/Jatin4224/task_mcp.git
cd task_mcp
npm install
npm run setup
```

`npm install` takes a minute or two (it fetches the native LanceDB and ONNX runtime builds). `npm run setup` compiles the TypeScript and indexes the 8 documents. The first run downloads the embedding model (about 90 MB) into `.cache/models/` in the project folder; after that everything works offline. Expect a summary like `Files indexed: 8   Total chunks: 53`. A line like `WARN lance_table_runtime … No existing dataset … it will be created` on the first run is LanceDB creating the index, not a problem.

Optional check (10–20 seconds): `npm run smoke` starts the server the way Claude Desktop does and runs the 4 demo questions against it.

## Connect an MCP client

### Claude Code

The repo includes a project [`.mcp.json`](.mcp.json), so there's nothing to configure: start Claude Code **in the project folder** (`claude` there, or open the folder in the desktop app; the config uses the relative path `dist/server.js`), approve the **mini-ai-brain** server when asked, and ask away. `/mcp` shows it as connected with 3 tools.

To add it by hand instead (from any folder):

```bash
claude mcp add mini-ai-brain -e AS_OF_DATE=2026-12-14 -- node /absolute/path/to/task_mcp/dist/server.js
```

### Claude Desktop

Open **Settings → Developer → Edit Config** (this opens `claude_desktop_config.json`), add the server, save, and restart Claude Desktop. Use **absolute paths**: Claude Desktop starts the server from its own folder.

**Windows** (`%APPDATA%\Claude\claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "mini-ai-brain": {
      "command": "node",
      "args": ["C:\\path\\to\\task_mcp\\dist\\server.js"],
      "env": { "AS_OF_DATE": "2026-12-14" }
    }
  }
}
```

**macOS** (`~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "mini-ai-brain": {
      "command": "/opt/homebrew/bin/node",
      "args": ["/Users/you/path/to/task_mcp/dist/server.js"],
      "env": { "AS_OF_DATE": "2026-12-14" }
    }
  }
}
```

On macOS, use the full path that `which node` prints (Claude Desktop doesn't see the PATH from nvm or Homebrew shells). On Windows, `"node"` works if Node is on the PATH; otherwise use the full path, e.g. `"C:\\Program Files\\nodejs\\node.exe"`.

`AS_OF_DATE=2026-12-14` (a Monday) fixes "today" so the overdue numbers match this README. Please keep it. Without it, "today" is your computer's real date, so the answers won't match this README: each overdue invoice's days overdue grows by one for every day past 14 Dec 2026, more invoices can count as overdue, and "tomorrow" in a follow-up is the day after the real date. (Claude Code needs nothing: the project's `.mcp.json` already sets it.)

## Try these 4 questions

| # | Ask | What you should see |
| - | --- | ------------------- |
| 1 | "What is our return policy for damaged tiles?" | Report within 48 hours with photos → free replacement from the same batch, citing **Return Policy.pdf › 3. Damaged or Broken Goods on Delivery** |
| 2 | "Which customers are more than 30 days overdue, and by how much?" | 5 customers, led by **Shree Ganesh Constructions ₹4,12,350.00**, grand total **₹8,64,300.50** |
| 3 | "Create a follow-up with the top overdue customer for tomorrow." | A **preview** first (Shree Ganesh Constructions, due **Tue 15 Dec 2026**, assigned to **Ravi Meena**); nothing is saved until you say yes; then one record in `data/sharma-building-supplies/followups.json` |
| 4 | "What was our profit last year?" | "I don't know": the data has no profit or cost figures; it offers only what it can do (show who owes money), never an estimate or "revenue" |

The five customers more than 30 days overdue (₹, as of 14 Dec 2026): Shree Ganesh Constructions 4,12,350.00 · Capital Build Solutions 1,86,400.00 · Chambal Infrastructure 1,24,750.50 · Lake City Constructions 98,200.00 · Pushkar Build Mart 42,600.00.

## How it works

![How Mini AI Brain works: the owner asks Claude (Claude Desktop or Claude Code); Claude talks to the mini-ai-brain server over MCP on stdio; the server's three tools read LanceDB (search_documents), invoices.csv and customers.csv (get_overdue_invoices) and write followups.json (create_follow_up); npm run ingest turns the PDF and Word files in data/<company>/docs/ into numbered sections, chunks, MiniLM vectors and LanceDB rows.](docs/images/architecture.webp)

<details>
<summary>Text version of the diagram</summary>

```
 Owner: "Which customers are more than 30 days overdue?"
        │
        ▼
 Claude Desktop / Claude Code   ← Claude picks a tool, reads the result, writes the answer,
        │                         following the server's instructions (cite sources, never guess)
        │  MCP over stdio (JSON-RPC on stdout; all logs go to stderr)
        ▼
 ┌──────────────────── mini-ai-brain server (Node + TypeScript) ────────────────────┐
 │  search_documents          get_overdue_invoices          create_follow_up         │
 │  (zod-validated input)     (zod-validated input)         preview → confirm+token  │
 │        │ embed query (MiniLM, local)  │ exact maths in integer paise  │ atomic write │
 └────────┼──────────────────────────────┼───────────────────────────────┼──────────────┘
          ▼                              ▼                               ▼
   LanceDB  doc_chunks             invoices.csv                  followups.json
   WHERE company_id = …            customers.csv                 (temp file + rename)
          ▲
          │ npm run ingest: PDF/DOCX → numbered sections → chunks (≤180 words)
          │                 → "[Doc > Section] text" → MiniLM vectors → LanceDB
   data/<company>/docs/
```

</details>

Everything for one company lives under `data/<COMPANY_ID>/`; adding a company means adding a folder and changing `COMPANY_ID`, with no code changes. Every vector query also filters on `company_id`.

| Tool | Input | What it returns | What it does not cover |
| ---- | ----- | --------------- | ---------------------- |
| `search_documents` | `query` (3–500 chars) | Up to 5 candidate passages with document, section, page and score; `found: false` when nothing passes the relevance threshold | Profit, costs, revenue, salaries, stock levels |
| `get_overdue_invoices` | `min_days_overdue` (whole number 0–3650, default 0) | Unpaid invoices more than N days past due, grouped by customer with city, credit limit and salesperson; exact totals; `as_of` | Sales, revenue, profit |
| `create_follow_up` | `customer`, `note`, `due_date` (+ `confirm`, `confirmation_token`) | First a preview and a token (nothing saved); with `confirm: true` and the token, the saved record; repeating the confirm returns `already_saved` | Editing or deleting follow-ups |

"I don't know" works in three layers: a relevance threshold drops clearly unrelated matches (profit scores 0.26 against a 0.35 threshold), the tool descriptions say what each tool doesn't cover, and the server instructions tell Claude to answer only from passages that actually contain the answer. See [NOTES.md](NOTES.md) for the measured numbers.

## Assumptions

- "More than 30 days overdue" means days overdue **strictly greater than 30**, counted from the due date. An invoice due today isn't overdue.
- The **top overdue customer** is the one with the highest total overdue amount; a tie goes to the one with the most days overdue.
- Currency is INR; CSV amounts are rupees with up to 2 decimals, calculated in integer paise.
- `paid` is `yes` / `no` (any case). Partial payments aren't modelled.
- A follow-up's due date can't be in the past (today is allowed). Any customer can get one, overdue or not, and it's assigned to that customer's salesperson automatically.
- "Profit" can't be answered: the data has no costs. There's deliberately no revenue tool.
- The official data folder hadn't arrived, so realistic fictional data was generated (`npm run generate-data`) and committed.
- `customers.csv` has an extra `credit_days` column (30 or 45) so invoice due dates match the Credit Terms document.
- Questions are expected in **English**: the local embedding model is English-only.

## Configuration

Every setting has a default, so a `.env` file is optional (copy [`.env.example`](.env.example) to change one). No API keys exist anywhere in the project.

| Variable | Default | Meaning |
| -------- | ------- | ------- |
| `COMPANY_ID` | `sharma-building-supplies` | Which `data/<COMPANY_ID>/` folder to serve |
| `DATA_DIR` | `./data` (from the project folder) | Folder holding one sub-folder per company |
| `MIN_RELEVANCE` | `0.35` | Minimum similarity (0–1) for a passage to count |
| `AS_OF_DATE` | today | Fixed "today" (`YYYY-MM-DD`) for overdue maths and due-date checks |
| `FORCE_JSON_STORE` | off | `1` uses the JSON vector store instead of LanceDB (set it for both ingest and the server) |

If LanceDB's native binary can't load on a machine, the server and ingest switch to the JSON vector store automatically, with a warning on stderr.

## Scripts

| Command | What it does |
| ------- | ------------ |
| `npm run setup` | Build + ingest (run once after `npm install`) |
| `npm run ingest` | Rebuild the document index (run again after changing `data/<company>/docs/`) |
| `npm start` | Start the MCP server on stdio (what MCP clients run) |
| `npm test` | Unit and integration tests (a fake embedder; never downloads the model) |
| `npm run smoke` | The 4 demo flows over real MCP with the real model |
| `npm run eval` | Retrieval accuracy on known questions, plus a threshold sweep |
| `npm run inspect` | Open the MCP Inspector to call tools by hand (downloads the Inspector through `npx`) |
| `npm run lint` / `npm run typecheck` | Biome and strict TypeScript checks |

## Project layout

```
src/
  server.ts            MCP server: instructions, tool registration, model warm-up
  config.ts tenancy.ts settings (zod) and the per-company paths
  tools/               one thin file per tool: schema, description, annotations
  services/            the logic: invoices, customers, followUps, documentSearch,
                       embedder (MiniLM), vectorStore (LanceDB + JSON fallback)
  ingest/              parsers (PDF/DOCX → sections), chunker, the ingest CLI
  lib/                 money (paise), dates, errors, stderr logger, tool results
scripts/               eval, smoke, sample-data generator
data/sharma-building-supplies/   docs/, customers.csv, invoices.csv
tests/                 vitest, named after the IDs in docs/TEST_CASES.md
docs/                  PRD, DECISIONS, TEST_CASES, TECH_STACK, DEMO_SCRIPT, ADR 0001
```

## Further reading

- [NOTES.md](NOTES.md): chunking, embeddings and vector-store choices, eval results, what was skipped, what's next, known limitations
- [ADR 0001](docs/adr/0001-local-only-retrieval-stack.md): why LanceDB + local MiniLM instead of Neon/Pinecone + hosted embeddings
- [docs/TECH_STACK.md](docs/TECH_STACK.md): every package, its version and why it was chosen
- [docs/DECISIONS.md](docs/DECISIONS.md) (every decision), [docs/PRD.md](docs/PRD.md), [docs/TEST_CASES.md](docs/TEST_CASES.md), [GLOSSARY.md](GLOSSARY.md)

## How this was built

Built with help from Claude Code; every part was reviewed and is understood by the author.

## License

[MIT](LICENSE)
