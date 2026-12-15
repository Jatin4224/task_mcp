# AGENTS.md

MCP server (TypeScript, stdio) that lets the owner of a fictional company, Sharma Building Supplies, ask plain-language questions: policy answers from documents (RAG over LanceDB) and numbers from CSV records. This is a take-home task for OARTH; reviewers score it by running it from the README, so **it works on a stranger's machine** outranks everything else.

## Sources of truth

- `docs/DECISIONS.md`: every agreed decision (F1–F13, Q1–Q61). It overrides every other doc. Read it before changing behaviour, scope or data.
- `docs/PRD.md`: tool specs (inputs, validation, outputs, flows), ingest rules, risks. Read it before building or changing a tool or the ingest pipeline.
- `docs/TEST_CASES.md`: acceptance cases by ID (A1…H9). Read it before writing tests; put the case ID in the test name.
- `docs/TECH_STACK.md`: packages, versions, platform notes. Read it before adding or upgrading a dependency.
- `GLOSSARY.md`: the business vocabulary. Use its terms (Overdue invoice, Days overdue, Top overdue customer, Follow-up, Preview, Source) in code, tool descriptions and replies.
- `docs/adr/`: why the stack is local-only (no accounts, no API keys).

When a decision is missing, ask the user, then record the answer in `docs/DECISIONS.md`.

## How we work

1. Build in milestones: scaffold → sample data → foundation → **ingest** → **tools** → **eval and tests** → **docs and demo**. `git log --oneline` shows which are done.
2. A milestone is done when `npm run build`, `npm run typecheck`, `npm run lint` and `npm test` all pass (CI runs the same four).
3. Finish each milestone with one local commit on `main`, then a walkthrough for the user: what was checked, a table of the files and what each does, and any surprises. The user must be able to explain every line in the interview, so wait for their go-ahead before the next milestone.
4. Push to `origin` (github.com/Jatin4224/task_mcp, public) only when the user asks.
5. Scope stays inside the brief's 8-hour cap: extra effort goes into quality (tests, evals, docs). New feature ideas go to PRD §14 "What's next".

The user prefers plain, simple explanations.

## Invariants

These are easy to break and invisible in any config file:

- **stdout is the MCP channel.** Log only through `src/lib/log.ts` (stderr).
- **Paths come from `companyPaths()` (`src/tenancy.ts`) or `PROJECT_ROOT`.** Claude Desktop starts the server from its own folder, so the current directory is unreliable.
- **Company isolation:** every file path is under `data/<COMPANY_ID>/`, and every vector query filters on `company_id`.
- **Money is integer paise** (`src/lib/money.ts`); format as ₹ only in output.
- **Dates are `YYYY-MM-DD` strings** (`src/lib/dates.ts`). "Today" is `config.asOfDate ?? todayIso()`; the demo uses `AS_OF_DATE=2026-12-14`.
- **Tools return through `runTool()`** (`src/lib/toolResult.ts`). Throw an `AppError` subclass for any message the owner should see.
- **Exactly 3 tools** with the brief's signatures. `create_follow_up` is two calls: preview, then `confirm: true` plus `confirmation_token`.
- **Answers are grounded:** policy answers cite document and section. For an Unanswerable question, say the data doesn't contain it and offer only what the tools can do.
- **ESM imports end in `.js`** (NodeNext), including imports of `.ts` files.
- **Sample data is generated:** edit `scripts/sample-data/*`, run `npm run generate-data`, commit the output. `tests/sample-data.test.ts` guards the data rules, including a single Top overdue customer.
- **Biome skips Markdown** (it broke tables and front matter once); hand-edit `.md` files.
- **Line endings are LF** (`.gitattributes`); the dev machine is Windows.
