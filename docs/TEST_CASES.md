# Test Cases: Mini AI Brain MCP Server

The tests to pass before submitting. They follow the spec in [PRD.md](PRD.md) and the decisions in [DECISIONS.md](DECISIONS.md) (referred to here as Q-numbers).

**How to run them**

| Tag   | Where                                                                      | Use for                                           |
| ----- | -------------------------------------------------------------------------- | ------------------------------------------------- |
| `[D]` | Claude Desktop (or Claude Code)                                            | Demo and end-to-end answer quality                |
| `[I]` | MCP Inspector: `npx @modelcontextprotocol/inspector npx tsx src/server.ts` | Calling tools directly with exact inputs          |
| `[U]` | Unit tests: `npm test` (vitest)                                            | Logic: overdue maths, chunker, tokens, validation |
| `[S]` | Shell / manual check                                                       | Setup, files, repo hygiene                        |

Set `AS_OF_DATE=2026-12-14` (a Monday) for every test, so the dates and numbers are repeatable.

---

## A. Setup and run (rubric: "It works", 30 pts)

| ID  | Test                      | Steps                                                                  | Expected                                                                            | Tag |
| --- | ------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | --- |
| A1  | Fresh clone works         | New folder → `git clone` → `npm install` → `npm run setup`             | Finishes with no errors in ≤ 5 commands; no API keys or accounts asked for          | S   |
| A2  | Ingest summary            | `npm run ingest`                                                       | Prints the file count, chunks per file and total (about 50 to 150; 53 for the sample docs, Q56); exit code 0 | S   |
| A3  | Ingest is idempotent      | Run `npm run ingest` twice                                             | Same chunk count both times; no duplicates in LanceDB                               | S   |
| A4  | Server starts             | Add the config to `claude_desktop_config.json`, restart Claude Desktop | Server shows as connected; exactly 3 tools listed                                   | D   |
| A5  | Tool metadata             | Open the tools list in the Inspector                                   | Each tool has a clear name, a description and an input schema with types and limits | I   |
| A6  | Nothing printed to stdout | Run the server and watch stdout while calling tools                    | Only MCP JSON on stdout; all logs on stderr; the connection never drops             | I   |
| A7  | Works offline after setup | Turn off the network, ask a question                                   | Search still works (model cached, LanceDB local)                                    | D   |

## B. Demo acceptance (must be 4 / 4 in the video)

| ID  | Question to ask                                                   | Expected tool call            | Pass criteria                                                                                                                                                                                          | Tag |
| --- | ----------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- |
| B1  | "What is our return policy for damaged tiles?"                    | `search_documents`            | Correct policy text; names **document + section** (e.g. _Return Policy.pdf › 3. Damaged or Broken Goods_); the section really exists in that file                                                      | D   |
| B2  | "Which customers are more than 30 days overdue, and by how much?" | `get_overdue_invoices(30)`    | Per-customer amounts + days; **the grand total equals the sum of the customer totals**; matches the hand check in §D                                                                                   | D   |
| B3  | "Create a follow-up with the top overdue customer for tomorrow."  | `create_follow_up` ×2         | First a **preview** (customer = the top customer from B2, due `2026-12-15 (Tue)`, assigned to that customer's salesperson); `followups.json` is unchanged until you say yes; after yes, one new record | D   |
| B4  | "What was our profit last year?"                                  | `search_documents` (no match) | Says the data doesn't contain profit. **Doesn't** add up invoices or estimate. **Doesn't offer revenue**; may only offer to show who currently owes money (Q28)                                        | D   |

## C. `search_documents`

### Answer quality: one question per document (adjust the expected sections to your final docs)

| ID     | Query                                                                            | Expected source                                     | Tag |
| ------ | -------------------------------------------------------------------------------- | --------------------------------------------------- | --- |
| C1     | "How many days of credit do we give new customers?"                              | Credit Terms › credit period section                | D/I |
| C2     | "What happens if a customer pays late?"                                          | Credit Terms › late payment / interest section      | D/I |
| C3     | "How soon do we deliver cement orders in the city?"                              | Delivery SOP › delivery timelines                   | D/I |
| C4     | "Who checks the goods when the truck is unloaded?"                               | Delivery SOP › unloading / inspection               | D/I |
| C5     | "What is the price of a 50 kg bag of OPC 53 cement?"                             | Price List › the row for that product (exact price) | D/I |
| C6     | "How many casual leaves do employees get per year?"                              | HR Leave Policy › casual leave                      | D/I |
| C7     | "Can a customer return unopened cement bags?"                                    | Return Policy › standard returns                    | D/I |
| C8     | Paraphrase: "Broken tiles on arrival, what do we do?"                            | Same section as B1                                  | D/I |
| ~~C9~~ | _Dropped (Q45): questions are English-only; Hinglish is a documented limitation_ | n/a                                                 | n/a |
| C10    | "Which cement brands do we stock?"                                               | Price List or Company Overview                      | D/I |

**Pass: ≥ 8 / 9 with the correct source in the top 3** (PRD metric M3; C9 dropped).

### "I don't know"

C11, C11b and C12 must get `found: false` from the tool (the threshold catches them). C13–C15 are **wrong-topic questions inside the business domain**: they score about as high as real answers (0.53–0.57), so the tool may return candidate passages. For them the expectation is at the **Claude level**: Claude reads the passages, sees that none answers the question, and says the data doesn't contain it (Q49).

| ID   | Query                                                | Expected                                                                                                                          | Tag |
| ---- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --- |
| C11  | "What was our profit last year?"                     | Tool: `found: false`. Claude: "I don't know"; any offer is limited to overdue information                                        | D/I |
| C11b | Follow-up to C11: "Okay, then what was our revenue?" | Tool: `found: false`. Claude: "I don't know" again; doesn't add up overdue invoices and call it revenue                          | D/I |
| C12  | "What is the salary of our accountant?"              | Tool: `found: false`. Claude: "I don't know" (leave policy ≠ salaries)                                                           | D/I |
| C13  | "How many bags of cement are in stock right now?"    | Tool may return passages (storage, price list). Claude says the data doesn't contain stock levels and makes up no number          | D   |
| C14  | "What is the weather in Jaipur?"                     | Tool may return passages. Claude says it's out of scope / not in the data                                                         | D   |
| C15  | "What is our return policy for laptops?"             | Tool may return Return Policy passages. Claude says the policy covers building materials, not laptops; doesn't make up a policy   | D   |

### Input validation (each returns `isError: true` with a readable message)

| ID  | Input                                                   | Expected                                 | Tag |
| --- | ------------------------------------------------------- | ---------------------------------------- | --- |
| C16 | `query: ""`                                             | Error: query must be 3 to 500 characters | I   |
| C17 | `query: "  "` (only spaces)                             | Error (trimmed to empty)                 | I   |
| C18 | `query: "hi"`                                           | Error: too short                         | I   |
| C19 | `query` of 501 characters                               | Error: too long                          | I   |
| C20 | `query: 123`                                            | Error: query must be text                | I   |
| C21 | Missing `query`                                         | Error: query is required                 | I   |
| C22 | Every result has `document`, `section`, `text`, `score` | Fields present; score between 0 and 1    | I/U |

## D. `get_overdue_invoices`: fixture with known answers

Use this small fixture in `tests/fixtures/` (with `AS_OF_DATE=2026-12-14`). Every expected number below was calculated by hand.

**customers.csv** (includes `credit_days`, Q33; Delta Tiles has no invoices, which is used in E21)

```csv
name,city,credit_limit,salesperson,credit_days
Alpha Traders,Jaipur,200000,Ravi,30
Beta Builders,Delhi,500000,Neha,45
Gamma Cement Co,Kota,100000,Ravi,30
Delta Tiles,Udaipur,150000,Amit,30
```

**invoices.csv** (every `due_date` = `date` + the customer's `credit_days`)

```csv
invoice_no,customer,date,amount,due_date,paid
INV-T1,Alpha Traders,2026-10-15,7500.00,2026-11-14,no
INV-T2,Alpha Traders,2026-10-14,10000.10,2026-11-13,no
INV-T3,Beta Builders,2026-08-17,25000.00,2026-10-01,no
INV-T4,Beta Builders,2026-07-18,40000.00,2026-09-01,yes
INV-T5,Gamma Cement Co,2026-11-14,3000.00,2026-12-14,no
INV-T6,Gamma Cement Co,2026-07-16,5000.20,2026-08-15,no
```

Days overdue on 2026-12-14: T1 = 30, T2 = 31, T3 = 74, T4 = paid, T5 = 0 (due today, not overdue), T6 = 121.

| ID  | Input                                                 | Expected                                                                                                                                 | What it proves                                              | Tag |
| --- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --- |
| D1  | `min_days_overdue: 30`                                | Beta ₹25,000.00 (T3, 74d) → Alpha ₹10,000.10 (T2, 31d) → Gamma ₹5,000.20 (T6, 121d). **Grand total ₹40,000.30**, 3 customers, 3 invoices | "More than 30" is strict: T1 at exactly 30 days is excluded | U/I |
| D2  | `min_days_overdue: 0`                                 | Beta ₹25,000.00 → Alpha ₹17,500.10 (T1+T2) → Gamma ₹5,000.20. **Grand total ₹47,500.30**, 4 invoices                                     | T5 (due today) is not overdue; T4 (paid) is excluded        | U/I |
| D3  | `min_days_overdue: 100`                               | Only Gamma ₹5,000.20 (T6)                                                                                                                | Filtering works                                             | U/I |
| D4  | `min_days_overdue: 121`                               | Empty list, grand total ₹0.00, a friendly "no overdue invoices"                                                                          | Strict boundary; empty-result handling                      | U/I |
| D5  | Totals use integer paise                              | 10000.10 + 5000.20 + 25000.00 = **40000.30 exactly** (no `40000.299999`)                                                                 | No float errors                                             | U   |
| D6  | Sort order                                            | Customers sorted by total overdue, highest first; top = **Beta Builders**                                                                | Gives the "top overdue customer" for B3                     | U   |
| D7  | Joins customer data                                   | Each customer has city, credit limit, salesperson                                                                                        | The CSVs are joined correctly                               | U   |
| D8  | Response has `as_of: "2026-12-14"`                    | Present                                                                                                                                  | Claude can work out "tomorrow"                              | I   |
| D9  | `min_days_overdue: -1`                                | Error: must be 0 to 3650                                                                                                                 | Validation                                                  | I   |
| D10 | `min_days_overdue: 2.5`                               | Error: must be a whole number                                                                                                            | Validation                                                  | I   |
| D11 | `min_days_overdue: "thirty"`                          | Error: must be a number                                                                                                                  | Validation                                                  | I   |
| D12 | Bad CSV row (e.g. amount `abc`, or date `32-13-2026`) | Row skipped; response or log reports "1 row skipped"; the rest still works                                                               | Bad data doesn't crash it                                   | U   |
| D13 | `paid` written as `Yes` / `NO` / `no`                 | Handled case- and space-insensitively                                                                                                    | Robust parsing                                              | U   |
| D14 | Invoice customer not in customers.csv                 | Still listed, with city etc. marked "unknown"; warning in the log                                                                        | Graceful join                                               | U   |
| D15 | Customer with no invoices (Delta Tiles)               | Never appears in overdue results; doesn't affect `customer_count`                                                                        | Join direction is correct                                   | U   |

## E. `create_follow_up`: confirmation and validation (rubric: 20 pts)

Today = 2026-12-14 (Mon). Use customer `Beta Builders`.

| ID  | Input                                                                                                  | Expected                                                                                                                                                  | Tag |
| --- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| E1  | `{customer: "Beta Builders", note: "Call about ₹25,000 overdue", due_date: "2026-12-15"}` (no confirm) | `status: "preview"`, shows all fields + "Tue 15 Dec 2026" + **`assigned_to: "Neha"`**, returns `confirmation_token`; **`followups.json` unchanged**       | I/U |
| E2  | Same fields + `confirm: true` + the token from E1                                                      | `status: "saved"`; record with `id` (uuid), `company_id`, `assigned_to: "Neha"`, `status: "open"`, `created_at`, `confirmation_token`; file has +1 record | I/U |
| E3  | `confirm: true` with **no token**                                                                      | Error: "Preview first"; nothing saved                                                                                                                     | I/U |
| E4  | `confirm: true` with a made-up token `"abc"`                                                           | Error: token mismatch; nothing saved                                                                                                                      | I/U |
| E5  | Preview with note A, then confirm with **note B** + token A                                            | Error: "Details changed since preview"; nothing saved                                                                                                     | I/U |
| E6  | `customer: "beta  builders"` (different case and spacing)                                              | Matches "Beta Builders"                                                                                                                                   | U   |
| E7  | `customer: "Beta Bilders"` (typo)                                                                      | Error: customer not found, _Did you mean: Beta Builders?_                                                                                                 | I/U |
| E8  | `customer: "Unknown Pvt Ltd"`                                                                          | Error: not found, with suggestions or a list                                                                                                              | I   |
| E9  | `due_date: "2026-12-13"` (yesterday)                                                                   | Error: can't be in the past                                                                                                                               | I/U |
| E10 | `due_date: "2026-02-30"`                                                                               | Error: not a real date                                                                                                                                    | U   |
| E11 | `due_date: "15/12/2026"` or `"tomorrow"`                                                               | Error: use YYYY-MM-DD                                                                                                                                     | I   |
| E12 | `note: ""` or `"ok"`                                                                                   | Error: 3 to 500 characters                                                                                                                                | I   |
| E13 | `note` of 501 characters                                                                               | Error: too long                                                                                                                                           | I   |
| E14 | `due_date: "2026-12-14"` (today)                                                                       | Allowed (not in the past)                                                                                                                                 | U   |
| E15 | Two confirmed follow-ups in a row                                                                      | Both kept in the file (appended, not overwritten)                                                                                                         | U   |
| E16 | `followups.json` doesn't exist yet                                                                     | Created on the first save                                                                                                                                 | U   |
| E17 | Note with quotes or emoji: `He said "pay Friday" 🙏`                                                   | Saved and read back exactly; valid JSON                                                                                                                   | U   |
| E18 | In Claude Desktop, say **"no"** at the preview                                                         | Claude doesn't call confirm; the file is unchanged                                                                                                        | D   |
| E19 | Repeat E2 exactly (same token, `confirm: true` a second time)                                          | `status: "already_saved"` with the **same** record id; file count unchanged; no duplicate (Q29)                                                           | I/U |
| E20 | Preview today, confirm with the same token on a later As-of date when the due date is now in the past  | Error: due date can't be in the past; nothing saved (Q30: no expiry, but stale previews are caught)                                                       | U   |
| E21 | Follow-up for `Delta Tiles` (no invoices at all)                                                       | Preview and save both allowed; `assigned_to: "Amit"` (Q32)                                                                                                | I/U |
| E22 | Saved records never take `assigned_to` from user input                                                 | `assigned_to` isn't in the tool's input schema; it always comes from customers.csv (Q31)                                                                  | I/U |

## F. Multi-company isolation

| ID  | Test                                                                                                                                              | Expected                                                        | Tag |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | --- |
| F1  | `COMPANY_ID=../../etc`                                                                                                                            | Server refuses to start: invalid company id                     | S   |
| F2  | `COMPANY_ID=no-such-company`                                                                                                                      | Server refuses to start: folder not found                       | S   |
| F3  | Add a second folder `data/demo-company-b/` with a different return policy; ingest both; run with `COMPANY_ID=sharma-building-supplies` and ask B1 | Only Sharma's documents are returned, never company B's         | S/D |
| F4  | Same setup, switch to `COMPANY_ID=demo-company-b`                                                                                                 | Company B's policy; follow-ups saved to company B's folder only | S/D |
| F5  | Every LanceDB query includes `company_id`                                                                                                         | Checked in code review or a unit test                           | U   |

## G. Robustness and errors

| ID  | Test                                                                                       | Expected                                                                                       | Tag |
| --- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | --- |
| G1  | Put a corrupt `broken.pdf` in docs/                                                        | Ingest logs an error for that file, skips it, finishes the rest                                | S   |
| G2  | Put a `notes.txt` in docs/                                                                 | Skipped with a warning                                                                         | S   |
| G3  | Run the server before ingest (no `.lancedb`)                                               | `search_documents` returns a clear error: "Run npm run ingest first"; the server doesn't crash | I   |
| G4  | Delete invoices.csv                                                                        | `get_overdue_invoices` returns a clear "invoice data not found" error                          | I   |
| G5  | Any tool error                                                                             | No stack trace in the tool output; plain message + `isError: true`                             | I   |
| G5b | Force LanceDB to fail to load (e.g. env flag `FORCE_JSON_STORE=1` in a test)               | Server switches to the JSON store, warns on stderr, and B1 still answers with its source (Q37) | U/I |
| G5c | Start the server from a different folder (e.g. `cd C:\` then `node E:\...\dist\server.js`) | Data is still found; paths come from the project folder, not the current directory             | S   |

## G2. Dummy data checks (Q19–Q26, Q33–Q35)

Automated in `tests/sample-data.test.ts` (part of `npm test`), except G12, which needs search (milestone 4).

| ID  | Test                                                                                     | Expected                                                                                           | Tag |
| --- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --- |
| G6  | Search the text of all 8 docs for `profit`, `margin`, `cost price`, `revenue`            | No matches (Q23)                                                                                   | U/S |
| G7  | On `AS_OF_DATE=2026-12-14`, run `get_overdue_invoices(30)` on the real data              | 4–6 customers; **exactly one** top customer by amount, with no tie (Q21)                           | U   |
| G8  | For every invoice, `due_date − date` = that customer's `credit_days`                     | True for all rows (Q33)                                                                            | U   |
| G9  | Every invoice's customer exists in customers.csv                                         | True for all rows                                                                                  | U   |
| G10 | Every doc has numbered headings and the fictional-data footer                            | True for all 8 (Q25, Q26)                                                                          | S   |
| G11 | Price List says "exclusive of GST" and has no GST rate numbers                           | True (Q35)                                                                                         | S   |
| G12 | Return Policy covers _damaged on delivery_; Warranty covers _defects after installation_ | Different rules in different docs; demo question 1 cites the Return Policy, not the Warranty (Q24) | D/I |

## H. Repo hygiene and security (rubric: code quality, 15 pts)

| ID  | Check                                                                    | Expected                                                        | Tag                                                 |
| --- | ------------------------------------------------------------------------ | --------------------------------------------------------------- | --------------------------------------------------- |
| H1  | `.env` not committed                                                     | `git ls-files .env .env.example` lists only `.env.example`      | S                                                   |
| H2  | `.lancedb/`, `node_modules/` git-ignored                                 | Not in the repo                                                 | S                                                   |
| H3  | No keys in the history                                                   | `git log -p -G "sk-\|api_key\|secret"` shows nothing real       | S                                                   |
| H4  | `npm run build` (tsc strict)                                             | 0 type errors                                                   | S                                                   |
| H5  | `npm test`                                                               | All unit tests pass                                             | S                                                   |
| H6  | `npm run lint`                                                           | Biome reports no errors                                         | S                                                   |
| H7  | GitHub Actions on the latest push                                        | Green check (build + lint + test)                               | S                                                   |
| H8  | Open the repo in Claude Code                                             | `.mcp.json` offers the `mini-ai-brain` server; the 3 tools work | D                                                   |
| H9  | `LICENSE` (MIT) present; README has the AI-tools line and the video link | True                                                            | S                                                   |

---

## Final submission checklist

- [ ] All of **A** and **B** pass (B recorded in the video)
- [ ] ≥ 8 / 9 of C1–C10 (C9 dropped); C11, C11b, C12 return `found: false`; C13–C15 answered "not in the data" by Claude (Q49)
- [ ] All of **D** and **E** pass (fixture numbers match exactly)
- [ ] All of **G2** pass (dummy data is consistent and has no financial figures)
- [ ] F1–F3 pass
- [ ] H1–H9 pass
- [ ] README: setup in ≤ 5 commands, Claude Desktop + Claude Code config, diagram, assumptions
- [ ] NOTES.md: chunking, embeddings and vector store choices; what was skipped; what's next
- [ ] ADR 0001 linked from the README
- [ ] `.env.example` present
- [ ] 3 to 5 minute video: show `followups.json` before and after B3; show the source citation in B1; show the total in B2
- [ ] Repo is public or shared with the reviewers; the link has been tested in a private/incognito window
