# Demo script (3–5 minutes)

For recording the demo video in Claude Desktop with OBS (Q46). Expected answers come from [TEST_CASES.md](TEST_CASES.md) §B.

## Before you record

1. `npm run setup` has been run, and `npm run smoke` passes (it restores `followups.json` afterwards).
2. Claude Desktop config has `"AS_OF_DATE": "2026-12-14"` (see the README) and Claude Desktop was restarted. In **Settings → Developer**, the server shows as running.
3. Delete `data/sharma-building-supplies/followups.json` if it exists, so the "before" view is empty.
4. Open two windows side by side: Claude Desktop, and a terminal or editor in the project folder for showing `followups.json`.
5. Start a **new chat** so earlier answers don't influence this one.

## Script

| Time | Do | Say (roughly) | Check on screen |
| ---- | -- | ------------- | --------------- |
| 0:00 | Show the repo README briefly | "This is an MCP server for a building-supplies distributor. Claude Desktop is the chat; my server gives it three tools. Everything runs locally: no API keys, no accounts." | — |
| 0:30 | Show the tools list (the 🔨/tools icon) | "Exactly three tools: search documents, overdue invoices, and create a follow-up." | 3 tools |
| 0:45 | Ask **"What is our return policy for damaged tiles?"** | "Policy questions are answered from the PDFs and Word files, and it cites where the answer came from." | 48 hours, photos, free replacement; **Return Policy.pdf › 3. Damaged or Broken Goods on Delivery**. Point out it didn't use the Warranty's "after installation" rule |
| 1:30 | Ask **"Which customers are more than 30 days overdue, and by how much?"** | "Money comes from the invoice records, calculated exactly in code, never by the model." | 5 customers; Shree Ganesh Constructions ₹4,12,350.00 first; grand total **₹8,64,300.50** |
| 2:15 | Show `followups.json` doesn't exist (or is empty) | "Before the next question, there are no follow-ups." | — |
| 2:25 | Ask **"Create a follow-up with the top overdue customer for tomorrow."** | "It previews first. Nothing is saved yet." | Preview: Shree Ganesh Constructions, **Tue 15 Dec 2026**, assigned to **Ravi Meena**. Show the file is still unchanged |
| 2:55 | Reply **"Yes, save it."** | "Only after my explicit yes does it save, using a token tied to exactly what I saw." | `followups.json` now has one record (show it) |
| 3:25 | Ask **"What was our profit last year?"** | "And when the data doesn't contain the answer, it says so instead of guessing." | "I don't know / the data has no profit or cost figures"; it may offer to show who owes money; **no** estimate, **no** revenue offer |
| 3:55 | Close | "Setup is four commands; the README has the config for Claude Desktop and Claude Code, and NOTES.md explains the trade-offs." | — |

## If something goes wrong

- **The server isn't listed**: check the absolute paths in the config, then restart Claude Desktop fully (quit from the tray/menu bar).
- **"Run npm run ingest first"**: run `npm run setup` in the project folder.
- **Different overdue numbers**: `AS_OF_DATE` is missing from the config.
- **Claude saves without asking**: it can't. The confirm call needs the token from a preview, but say "no" once on a retake to show that nothing is saved.

## Extra checks worth doing once before recording (not in the video)

- Say **"no"** at a preview: nothing is saved (E18).
- "Okay, then what was our revenue?" after the profit question: still "I don't know", and it doesn't add up invoices (C11b).
- "How many bags of cement are in stock?", "What is the weather in Jaipur?", "What is our return policy for laptops?": Claude should say the data doesn't contain it (C13–C15; these depend on Claude reading the passages, Q49).
