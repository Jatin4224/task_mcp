# Notes: choices, trade-offs and what's next

The short version of why the system is built the way it is. Every decision, with its reason, is in [docs/DECISIONS.md](docs/DECISIONS.md) (F1–F13, Q1–Q62).

## Main choices

### The MCP client is the chatbot

The server has **no LLM of its own** (F1, F2). Claude in Claude Desktop or Claude Code picks the tool, reads its result and writes the answer. The server's job is to return trustworthy material: passages with their source, exact totals, and a safe way to save one thing. That means no API key, and less code to get wrong.

### Documents vs records

Only the PDF and Word documents go into vector search (F8). The CSVs are read directly by code, because "which customers are more than 30 days overdue" needs filtering, date maths and exact totals, which similarity search can't do. Money is held as **integer paise** and formatted as ₹ only in the output; the grand total is asserted to equal the sum of the invoices.

### Chunking

- **Split by numbered heading first** (`3. Damaged or Broken Goods on Delivery`), so every passage carries an exact section for the citation. PDF headings are lines matching `^\d+\. [A-Z]` that continue the numbering; Word headings are `<h2>` in mammoth's HTML.
- **At most about 180 words per chunk, with a 30-word overlap** when a section is longer: MiniLM reads only the first 256 tokens.
- **Context prefix before embedding**: the vector is made from `[Return Policy > 3. Damaged or Broken Goods on Delivery] <text>`, so the document and section names count towards the match; the raw text is stored separately for display.
- **Tables are chunked like any other section** (Q51). The whole cement price table is one chunk and scores 0.76 for "price of a 50 kg bag of OPC 53 cement", so row-level chunks weren't needed.
- Page footers ("Fictional sample data… Page N of M") and the title/version lines are stripped. PDF line wraps are joined back into sentences.
- Result: **8 files → 53 chunks** (every section is under 180 words, so one section = one chunk; Q56).

### Embeddings

`Xenova/all-MiniLM-L6-v2` through `@huggingface/transformers`, running locally (Q4): 384 dimensions, mean pooling, normalised. It's free, needs no key and is fast (a query embeds in a few milliseconds once loaded). The fp32 model is about 90 MB, downloaded once into the git-ignored `.cache/models/` during `npm run setup` (Q53, Q58). The server starts loading it in the background about a second after the client finishes connecting, so the first question isn't slow and the MCP handshake never waits for it (measured: initialize answers as fast as with no warm-up at all).

### Vector store

**LanceDB**, embedded and file-based, one folder per company (`data/<company>/.lancedb`), with every query filtered on `company_id` (F4, TEN-4). It needs no account, server or Docker: the reviewer runs `npm install` and it works. Neon (Postgres + pgvector) is the better production shape but would need an account or Docker; Pinecone needs a key and is overkill for 53 chunks. See [ADR 0001](docs/adr/0001-local-only-retrieval-stack.md).

A **JSON vector store** sits behind the same interface as an automatic fallback when LanceDB's native binary can't load (Q37). `FORCE_JSON_STORE=1` forces it for testing.

### "I don't know"

Three layers (F11):

1. **Relevance threshold** (`MIN_RELEVANCE` = 0.35): weak matches are dropped; if nothing is left the tool returns `found: false`.
2. **Tool descriptions** say what each tool doesn't cover (profit, costs, revenue, salaries, stock), and that search results are *candidates* to answer from only if they actually contain the answer.
3. **Server instructions**: cite document and section; use the tools' totals; never present invoice totals as profit or revenue; after "I don't know", offer only what the tools can do.

The threshold handles clearly unrelated questions. It **can't** handle wrong-topic questions inside the business domain (see the eval below): "How many bags of cement are in stock?" scores 0.57 against the price list, the same band as real answers (0.56–0.76). For those, Claude reads the passages and sees that none contains a stock figure (Q49).

### Safe follow-ups

`create_follow_up` is two calls. The first returns a **preview** (customer, note, due date with its weekday, and `assigned_to` = the customer's salesperson from `customers.csv`) plus a `confirmation_token`, and writes nothing. The second needs `confirm: true` and that token. The token is a SHA-256 of the normalised company, customer, note, due date and assignee, so:

- saving is impossible without a preview call;
- if any detail changed since the preview, the token no longer matches and the save is refused;
- the token is stored on the saved record, so confirming the same preview twice returns `already_saved` instead of a duplicate;
- there's no expiry, but the past-date check runs again on confirm, so a stale preview is caught;
- the assignee is part of the token too, so if the customer's salesperson changes between preview and confirm, the save is refused (Q59).

The token is a plain hash with no server secret (stateless by design, Q30). It protects against Claude skipping the preview or changing details by mistake, which is the real risk here; a client that computes the hash itself could skip the preview. A keyed hash (HMAC) with a per-company secret would close that if the server were ever exposed to untrusted clients.

`followups.json` is written to a temp file and renamed into place, so a crash can't leave a half-written file; saves in one process are serialised.

## Evaluation (`npm run eval`, real model, LanceDB, 2026-12-15)

**Answer quality**, correct document + section in the top 3 (TEST_CASES C1–C10, C9 dropped):

| ID | Question | First result (score) | Pass |
| -- | -------- | -------------------- | ---- |
| C1 | How many days of credit do we give new customers? | Credit Terms › 3. Credit Period (0.63) | ✅ |
| C2 | What happens if a customer pays late? | Credit Terms › 5. Late Payment (0.57) | ✅ |
| C3 | How soon do we deliver cement orders in the city? | Warranty and Quality Claims › 3. Cement: Quality Complaints (0.67) | ❌ |
| C4 | Who checks the goods when the truck is unloaded? | Delivery SOP › 4. Unloading at Site (0.60) | ✅ |
| C5 | What is the price of a 50 kg bag of OPC 53 cement? | Price List › 2. Cement (0.76) | ✅ |
| C6 | How many casual leaves do employees get per year? | HR Leave Policy › 4. Casual Leave (0.56) | ✅ |
| C7 | Can a customer return unopened cement bags? | Return Policy › 2. Standard Returns (0.67) | ✅ |
| C8 | Broken tiles on arrival, what do we do? | Return Policy › 3. Damaged or Broken Goods on Delivery (0.67) | ✅ |
| C10 | Which cement brands do we stock? | Company Overview › 2. What We Sell (0.66) | ✅ |

**8 / 9** (target ≥ 8). Demo question 1 ("return policy for damaged tiles") ranks Return Policy › 3 **first** (0.76), ahead of the Warranty's tiles section (0.68).

C3 misses because "cement" in the question pulls towards the Warranty's cement section; the delivery-timeline section talks about "orders" and "dispatch". Keyword (hybrid) search would likely fix it, but Q50 said to add hybrid search only below 8/9, so it's listed under "what's next" instead (Q57).

**Must be "not found"** at 0.35: profit 0.26, revenue 0.24, salary 0.21 → all `found: false` (3 / 3).

**Wrong-topic questions** (reported, not gated): cement stock → Price List › 2. Cement (0.57); weather in Jaipur → Delivery SOP › 2 (0.53); laptop returns → Return Policy › 1 (0.54). These pass the threshold, so the "I don't know" comes from Claude reading the passages (Q49).

**Threshold sweep:** every value from 0.30 to 0.55 keeps all 8 correct answers and blocks all 3 unrelated questions; 0.60 loses 3 answers. The lowest correct-answer score is 0.56 and the highest unrelated score 0.26. `MIN_RELEVANCE` stays at **0.35**: near the unrelated end of that safe range, because a paraphrased real question is more likely to score lower than the eval questions than an unrelated one is to score higher, and wrong-topic questions are handled by Claude anyway.

## What was skipped, and why

- **Hybrid search / re-ranker**: the eval met the target without it (Q50, Q57).
- **Row-level price-list chunks**: not needed; the table section answers price questions (Q51).
- **MCP elicitation** for a native confirmation dialog: client support varies; the preview + token flow works everywhere (Q5).
- **A revenue or sales tool, editing or deleting follow-ups, partial payments**: outside the brief's three tools (Q14, Q9).
- **Web UI, HTTP transport, auth, Docker, hosted services**: the MCP client is the UI, and the reviewer must be able to run it with zero accounts (F1, Q27).

## What's next

1. **Postgres + pgvector (e.g. Neon)**: one database for chunks, invoices and follow-ups, with row-level company isolation.
2. **Hybrid search** (BM25 + vectors) and a re-ranker, for exact terms like product codes, and for C3-style misses. LanceDB already has full-text search built in.
3. **MCP elicitation** for native confirmation dialogs where clients support it.
4. More read tools: customer balance, sales by month, credit-limit breaches.
5. Re-indexing when files change; document versioning.
6. HTTP transport + auth, for remote or multi-user use.
7. A bigger eval set, run in CI with a cached model.
8. A multilingual embedding model for Hindi/Hinglish questions.

## Known limitations

- **English only.** MiniLM is an English model; Hindi or Hinglish questions retrieve poorly (Q45).
- **Wrong-topic questions rely on Claude.** Stock, weather or laptop questions return candidate passages above the threshold; the tool description and server instructions make Claude say the data doesn't contain the answer, but that's model behaviour, not a hard guarantee (Q49).
- **One retrieval miss in the eval** (C3, above).
- **Intel Macs aren't supported** (Q60). The plan was the JSON fallback store for them (LanceDB has no Intel-Mac build), but the review found that the ONNX runtime behind the local model has no Intel-Mac build either, so the model can't load there; the server now says so in plain words instead of failing with a raw error. The JSON store still covers any machine where only LanceDB fails. Ingest and the server must use the same store setting; if they don't, search says to re-run `npm run ingest` with the server's `FORCE_JSON_STORE` setting.
- **"Today" is the real date by default.** The demo pins `AS_OF_DATE=2026-12-14` (in `.mcp.json` and the README's Claude Desktop config) so the numbers match; without it, the overdue list depends on the day you run it.
- **Regenerating the sample data changes the Word files' bytes** even when their content is identical, because the `docx` library embeds the creation time. The committed files are the reference; `npm run generate-data` is only needed to change the data.
- **The model download is about 90 MB** and needs the internet once; after `npm run setup`, everything works offline.
- **Follow-ups are written by one server process at a time.** Saves are serialised within a process; two separate servers writing the same company's `followups.json` at the same moment could race.
