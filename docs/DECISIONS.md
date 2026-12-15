# Decisions Log: Mini AI Brain

Everything we agreed before writing any code, plus the decisions made while building (Part 4). PRD.md and TEST_CASES.md have been updated to match. If they ever disagree with this file, **this file wins**.

Related files: [PRD.md](PRD.md) · [TEST_CASES.md](TEST_CASES.md) · [GLOSSARY.md](../GLOSSARY.md)

---

## Part 1: Foundations (decided while discussing the task)

| #   | Decision                                                                                                                                                   | Why                                                                                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| F1  | **No Next.js, no web UI.** The product is a Node + TypeScript MCP server.                                                                                  | The MCP client (Claude Desktop / Claude Code) is the chat UI. The brief doesn't score a UI.                |
| F2  | **No LLM inside our server.** Claude in the MCP client picks the tools and writes the answers.                                                             | No API key needed; less code.                                                                              |
| F3  | **We need an embedding model, not an LLM.**                                                                                                                | An embedding model turns text into vectors for search; it doesn't write answers.                           |
| F4  | **Vector store: LanceDB** (embedded, file-based).                                                                                                          | Zero accounts or setup for the reviewer ("It works" = 30 pts). A real vector DB with `company_id` filters. |
| F5  | Neon (Postgres + pgvector) is documented as the **production next step**, not used now.                                                                    | Best long-term choice, but it adds account or Docker setup for the reviewer.                               |
| F6  | Pinecone is **not used**.                                                                                                                                  | Needs an account and key; overkill for about 150 chunks.                                                   |
| F7  | A plain JSON vector store is the **fallback only** if LanceDB fails to install.                                                                            | It would look like a shortcut if used by choice.                                                           |
| F8  | **Only `docs/` goes into RAG.** The CSVs are read directly by code; follow-ups are written to a JSON file.                                                 | Similarity search can't do filtering, date maths or totals.                                                |
| F9  | **Chunk by heading**, about 180 words max, 30-word overlap; ~~one chunk per price-list row with headers repeated~~ (replaced by **Q51**); prefix `[Doc > Section]` before embedding. | Gives exact section citations; MiniLM cuts off input at about 256 tokens.                                  |
| F10 | Each chunk stores: `id, company_id, document, section, page, chunk_index, text, vector`.                                                                   | Text for the answer, vector for search, doc + section for the citation, company_id for isolation.          |
| F11 | **"I don't know" in 3 layers:** relevance threshold (`MIN_RELEVANCE` = 0.35), tool descriptions that say what they don't cover, and server instructions.   | The brief scores "says I don't know when it should".                                                       |
| F12 | Setup: `git clone` → `npm install` → `npm run setup` (build + ingest).                                                                                     | Under the 5-command limit.                                                                                 |
| F13 | All logs go to **stderr**.                                                                                                                                 | stdout is the MCP protocol; printing there breaks the connection.                                          |

---

## Part 2: Grilling decisions

### Round 1: scope, demo, core rules

| #   | Question               | Decision                                                                                                                                                                               |
| --- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Official data folder?  | **Not received.** We create our own realistic dummy data and commit it (the brief allows this on page 1).                                                                              |
| Q2  | Deadline?              | **No deadline pressure**, see Q27 for how this affects scope.                                                                                                                          |
| Q3  | Demo client            | **Record in Claude Desktop**; document both Claude Desktop and Claude Code in the README.                                                                                              |
| Q4  | Embedding model        | **Local `all-MiniLM-L6-v2`** via `@huggingface/transformers`. No API key.                                                                                                              |
| Q5  | Follow-up confirmation | **Preview + `confirmation_token`** (two calls). MCP elicitation goes in "next steps".                                                                                                  |
| Q6  | "Top overdue customer" | **Highest total overdue amount**; a tie goes to the most days overdue.                                                                                                                 |
| Q7  | "More than 30 days"    | **Strictly greater than 30.** An invoice exactly 30 days overdue is excluded.                                                                                                          |
| Q8  | What "today" means     | **Real date by default**; `AS_OF_DATE` in `.env` overrides it for the demo and tests.                                                                                                  |
| Q9  | Partial payments       | **Not modelled.** An invoice is either fully paid or fully owed.                                                                                                                       |
| Q10 | Currency               | **INR**, calculated in **integer paise**, shown as ₹1,24,500.00.                                                                                                                       |
| Q11 | Profit answer          | Replaced by **Q28**.                                                                                                                                                                   |
| Q12 | Follow-up storage      | **`data/<company>/followups.json`** with atomic writes.                                                                                                                                |
| Q13 | Due date in the past   | **Rejected.** Today is allowed.                                                                                                                                                        |
| Q14 | Tool signatures        | **Exactly as the brief:** `search_documents(query)`, `get_overdue_invoices(min_days_overdue)`, `create_follow_up(customer, note, due_date)` + only `confirm` and `confirmation_token`. |
| Q15 | Package manager        | **npm**, Node **>= 22.12**. Corrected from ">= 20" after a registry check: LanceDB needs Node ≥ 22 and vitest needs ^22.12.                                                            |
| Q16 | Repo                   | **Public GitHub.**                                                                                                                                                                     |
| Q17 | Company id             | **`sharma-building-supplies`**                                                                                                                                                         |
| Q18 | Unit tests             | **P0** (required): overdue maths, confirmation token, validation.                                                                                                                      |

### Round 1b: dummy data

| #   | Question                   | Decision                                                                                                                                                                                                                    |
| --- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q19 | Which documents            | **8 docs:** Return Policy (PDF), Credit Terms (DOCX), Delivery SOP (PDF), Price List (PDF table), HR Leave Policy (DOCX), Warranty & Quality Claims (DOCX), Site Safety & Material Handling (PDF), Company Overview (DOCX). |
| Q20 | How the data is created    | **Script** `scripts/generate-sample-data.ts` creates the PDFs, DOCX files and CSVs, **and the generated files are committed.**                                                                                              |
| Q21 | Data volume                | About **25 customers**, about **150 invoices** across 2026, 15–20% unpaid, **4–6 customers more than 30 days overdue**, **one clear top customer** (no tie).                                                                |
| Q22 | Setting                    | **Jaipur-based**; customers in Jaipur, Ajmer, Kota, Udaipur, Gurugram and Delhi; Indian business names; realistic 2026 INR prices; 3–4 salespeople.                                                                         |
| Q23 | Profit-like content        | **No profit, margin, cost-price or revenue figures in any doc.**                                                                                                                                                            |
| Q24 | Damaged tiles vs warranty  | Return Policy: **damaged on delivery** (report within 48h with photos → free replacement). Warranty doc: **manufacturing defects after installation** (a different rule).                                                   |
| Q25 | Heading style              | **Numbered headings** in every doc ("3. Damaged or Broken Goods"). Messy real documents are noted as future work.                                                                                                           |
| Q26 | Fictional label            | README note + a footer on every doc: "Fictional sample data created for the OARTH assignment".                                                                                                                              |
| Q27 | What "infinite time" means | **Respect the 8-hour cap in spirit:** extra time goes into quality (tests, eval, README, rehearsed demo), **not new features**. The "what's next" items stay in NOTES.md. The eval script also becomes P0.                  |

### Round 2: edge cases

| #   | Question                            | Decision                                                                                                                                                                                                                                                    |
| --- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q28 | Profit answer (replaces Q11)        | Say **"I don't know, the data has no profit or cost figures"**, then offer **only what the tools can do**: "I can show which customers currently owe you money." Never offer revenue; never add invoices up as profit. Done in wording only, no extra tool. |
| Q29 | Same token confirmed twice          | **No duplicates.** The second confirm returns the existing record ("already saved"). One preview = at most one follow-up.                                                                                                                                   |
| Q30 | Token expiry                        | **No expiry.** The token is tied to company + customer + note + due date (+ assignee since Q59); the past-date check blocks stale previews.                                                                                                                                        |
| Q31 | Who owns a follow-up                | Server **automatically adds `assigned_to` = the customer's salesperson**, shown in the preview.                                                                                                                                                             |
| Q32 | Which customers can get a follow-up | **Any customer** in `customers.csv`, overdue or not.                                                                                                                                                                                                        |
| Q33 | Due dates vs Credit Terms           | **Consistent:** add a `credit_days` column (30 standard, 45 for approved customers); due date = invoice date + credit days. The extra column is noted in the README.                                                                                        |
| Q34 | Demo date                           | **`AS_OF_DATE=2026-12-14`** (Monday) → "tomorrow" = **Tue 15 Dec 2026**. Invoices run from January to early December 2026.                                                                                                                                  |
| Q35 | GST                                 | Price List says **"All prices exclusive of GST"**, with no rate numbers.                                                                                                                                                                                    |
| Q36 | ADR                                 | **One ADR:** `docs/adr/0001-local-only-retrieval-stack.md` (why LanceDB + local MiniLM over Neon/Pinecone + hosted embeddings).                                                                                                                             |

### Round 3: stack, repo and workflow (see [TECH_STACK.md](TECH_STACK.md))

| #   | Question                      | Decision                                                                                                                                                                                |
| --- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q37 | Intel Mac (no LanceDB binary) | **Automatic fallback** to the JSON vector store behind the same interface, with a warning on stderr.                                                                                    |
| Q38 | Repo layout                   | `E:\assignment` **is the repo**. README, NOTES.md and GLOSSARY.md stay at the root; PRD, DECISIONS, TEST_CASES and TECH_STACK move into `docs/` (at milestone 1) and **are committed**. |
| Q39 | Git / GitHub                  | Repo name **`mini-ai-brain`** (the GitHub repo was created as **`task_mcp`**; the MCP server is still called `mini-ai-brain`). `git init` at milestone 1; the public GitHub repo is created with `gh` **only when you say so**.                                                         |
| Q40 | TypeScript version            | **7.0**; pin 5.9 only if a library's types break (and note it).                                                                                                                         |
| Q41 | Lint and format               | **Biome** (`npm run lint`).                                                                                                                                                             |
| Q42 | CI                            | **GitHub Actions**: build + lint + test on every push. The eval script stays local.                                                                                                     |
| Q43 | License                       | **MIT**.                                                                                                                                                                                |
| Q44 | Claude Code setup             | Commit a project **`.mcp.json`**, so Claude Code needs no setup. Claude Desktop uses the README config.                                                                                 |
| Q45 | Hindi / Hinglish questions    | **English only.** Test C9 is dropped; noted as a limitation; a multilingual model goes in "next steps".                                                                                 |
| Q46 | Demo video                    | **OBS**, with your voice, uploaded as an **unlisted YouTube** link in the README.                                                                                                       |
| Q47 | Mentioning AI tools           | One honest README line: built with help from Claude Code, every part reviewed and understood by you.                                                                                    |
| Q48 | How we build                  | **Milestones**: scaffold → dummy data → ingest → tools → tests → docs. One small commit each, and **a walkthrough with you after each** before moving on. (The pause is replaced by **Q55**.)                               |

---

## Part 3: What these decisions change in the existing files

✅ All applied (PRD v2, TEST_CASES updated, ADR 0001 written).

| File                                                                   | Change                                                                                                                                          |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| PRD.md                                                                 | §4 scope: unit tests + eval script move from P1 to **P0** (Q18, Q27)                                                                            |
| PRD.md                                                                 | §6.2 `create_follow_up`: add `assigned_to` (Q31), the no-duplicate rule (Q29), any customer (Q32)                                               |
| PRD.md                                                                 | §6.4 server instructions: profit wording per Q28                                                                                                |
| PRD.md                                                                 | §6.1 / data: 8-doc list, generator script, `credit_days` column, dummy-data rules (Q19–Q26, Q33, Q35)                                           |
| PRD.md                                                                 | §9 demo: `AS_OF_DATE=2026-12-14` (Q34)                                                                                                          |
| PRD.md                                                                 | §12 assumptions: add Q9, Q28, Q32, Q33                                                                                                          |
| TEST_CASES.md                                                          | Add tests for Q29 (double confirm), Q31 (assigned_to in preview), Q32 (follow-up for a non-overdue customer), Q28 (B4 offers only overdue info) |
| TEST_CASES.md                                                          | §D fixture: add the `credit_days` column                                                                                                        |
| docs/adr/0001-local-only-retrieval-stack.md                            | Create (Q36)                                                                                                                                    |
| PRD, TECH_STACK, TEST_CASES                                            | Round 3 (Q37–Q48) ✅ applied                                                                                                                    |
| File moves into `docs/`, `git init`, LICENSE, `.mcp.json`, CI workflow | ✅ Done in milestone 1                                                                                                                         |

---

## Part 4: Decisions made while building (session 2)

These postdate Parts 1–3 and win where they conflict. The measurements behind them: with MiniLM and section-level chunks, real answers score **0.56–0.76**; wrong-topic questions inside the business domain (cement stock 0.57, weather in Jaipur 0.53, laptop returns 0.54) score in the same band; clearly unrelated ones (profit 0.26, revenue 0.22, salary 0.21) score far below.

| #   | Question                            | Decision |
| --- | ----------------------------------- | -------- |
| Q49 | What the threshold can and can't do | A threshold alone **can't** separate wrong-topic questions (0.53–0.57) from real answers (from 0.56). Keep `MIN_RELEVANCE` = **0.35** to catch clearly unrelated questions (profit, revenue, salary → `found: false`). For the rest, "I don't know" comes from **Claude reading the candidate passages**, guided by the tool description ("results are candidates; answer only if a passage actually contains the answer") and the server instructions. TEST_CASES C13–C15 become Claude-level expectations, not `found: false`. |
| Q50 | Hybrid search                       | **Measure first.** Add hybrid (keyword + vector) search via LanceDB's built-in full-text search **only if** `npm run eval` scores below 8/9. Record the numbers either way (NOTES.md). |
| Q51 | Price-list chunks                   | **No row-level chunks.** A table section is chunked like any other section (the whole "2. Cement" table fits in one chunk and scores 0.76 for the OPC 53 question). Replaces part of F9 and PRD ING-4. |
| Q52 | Embeddings in tests and CI          | Unit tests and CI use a **deterministic fake embedder** behind the same `Embedder` interface. The real model runs only in `npm run eval`, `npm run smoke` and local checks. **CI never downloads the model.** |
| Q53 | Where the model is cached           | In a git-ignored **`.cache/models/`** at the project root (`env.cacheDir` set from `PROJECT_ROOT`, never the current directory). `npm run setup` downloads it once; afterwards everything works offline. |
| Q54 | Tool metadata                       | Every tool gets **annotations** (`search_documents`, `get_overdue_invoices`: `readOnlyHint: true`; `create_follow_up`: `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: true` because the token makes a repeat confirm a no-op) and an **`outputSchema`**, after checking in the installed SDK how it behaves with `isError` results. |
| Q55 | Workflow for milestones 3–6         | Built in one continuous session. Q48's pause after each milestone is replaced by **one local commit per milestone plus a written walkthrough per milestone** in the final handoff. Nothing is pushed without your OK. |
| Q56 | Chunk count below the estimate      | The 8 sample docs give **53 chunks**, not "about 60–150": every section is under 180 words, so each section is exactly one chunk. **Accepted as is**; padding or splitting sections further would only weaken citations. PRD §6.1 and TEST_CASES A2 now say "about 50–150". |
| Q57 | Q50 outcome: hybrid search?         | **Not added.** `npm run eval` scores **8/9** with vector search alone (only C3 misses: "How soon do we deliver cement orders in the city?" ranks Warranty › 3. Cement complaints first), so Q50's condition (< 8/9) didn't trigger. B1 ranks Return Policy › 3 first (0.76). The sweep shows every threshold from 0.30 to 0.55 keeps all 8 correct answers and blocks profit/revenue/salary (0.26/0.24/0.21); `MIN_RELEVANCE` stays **0.35**, leaving more room for paraphrased real questions than for unrelated ones. Numbers in NOTES.md. |
| Q58 | Model size and precision            | The full-precision (fp32) model file is **about 90 MB**, not "about 25 MB" (that's the 8-bit quantised file). We **keep fp32** (`dtype: 'fp32'` pinned): every score in this log was measured with it, and the download happens once during `npm run setup`. ADR 0001 and PRD now say about 90 MB. |
| Q59 | Review: what the token covers       | The confirmation token now also hashes **`assigned_to`** (the customer's salesperson), so a preview approved for one salesperson can't be saved under another if `customers.csv` changes in between. It stays a plain SHA-256 with no secret (stateless, Q30): it stops Claude skipping the preview or changing details by mistake, not a client that computes the hash itself; NOTES.md says so, and an HMAC is the upgrade if the server is ever exposed. Side effect: if the salesperson changes after a follow-up was saved, repeating the old confirm is refused ("details changed") instead of returning `already_saved`; a new preview would save a second follow-up under the new salesperson, which is intended. |
| Q60 | Review: Intel Macs                  | **Not supported.** The review found that `onnxruntime-node` (which runs MiniLM) ships no macOS-x64 build, so the JSON store fallback (Q37) can't rescue Intel Macs: the model itself can't load. The server and ingest now say so in plain words. Supported: Windows x64/arm64, macOS Apple Silicon, Linux x64/arm64. The JSON fallback stays for any machine where only LanceDB fails. |
| Q61 | Review: headings and dispositions   | Parsers accept more heading styles for documents other than the samples (DOCX sections at the highest heading level used twice or more, h1/h2/h3, PDF `3.1` sub-headings, ALL-CAPS headings only when a PDF has no numbered ones); the sample docs give the same 53 sections. Dismissed with reasons: error results carry no `company` field (PRD §6.2's "every response" read as successful responses; errors are a plain message per G5); the SDK's "MCP error -32602: Input validation error:" prefix on our validation messages (added by the SDK, not ours to change); the video link (added by the author after recording). |
