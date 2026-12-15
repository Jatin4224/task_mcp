/**
 * `npm run smoke`: the 4 demo flows end to end, over real MCP, with the real model.
 *
 * Spawns `node dist/server.js` exactly as Claude Desktop does (stdio, started from a DIFFERENT
 * working folder, AS_OF_DATE=2026-12-14) and calls the tools the way Claude would. Any stray
 * output on stdout would break the connection, so a passing run also proves stdout hygiene.
 *
 * Local only (downloads/uses the model); never run in CI. Needs `npm run setup` first.
 * followups.json is backed up before and restored afterwards, so the demo starts clean.
 */
import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { PROJECT_ROOT } from '../src/lib/paths.js';

const AS_OF = '2026-12-14';
const COMPANY = 'sharma-building-supplies';
const SERVER = join(PROJECT_ROOT, 'dist', 'server.js');
const FOLLOW_UPS = join(PROJECT_ROOT, 'data', COMPANY, 'followups.json');

type Data = Record<string, unknown>;

function data(result: CallToolResult, label: string): Data {
  if (result.isError) {
    const text = result.content.map((c) => (c.type === 'text' ? c.text : '')).join(' ');
    throw new Error(`${label} returned an error: ${text}`);
  }
  assert.ok(result.structuredContent, `${label}: no structuredContent`);
  return result.structuredContent as Data;
}

async function followUpCount(): Promise<number> {
  if (!existsSync(FOLLOW_UPS)) return 0;
  return (JSON.parse(await readFile(FOLLOW_UPS, 'utf8')) as unknown[]).length;
}

function step(name: string): void {
  console.log(`\n▶ ${name}`);
}

async function main(): Promise<void> {
  assert.ok(existsSync(SERVER), 'dist/server.js not found: run `npm run setup` first.');
  const backup = existsSync(FOLLOW_UPS) ? await readFile(FOLLOW_UPS) : undefined;

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER],
    cwd: tmpdir(), // not the project folder: proves paths don't depend on cwd (G5c)
    env: { ...getDefaultEnvironment(), COMPANY_ID: COMPANY, AS_OF_DATE: AS_OF },
    stderr: 'ignore',
  });
  const client = new Client({ name: 'smoke-test', version: '1.0.0' });
  const started = Date.now();
  await client.connect(transport);
  console.log(`Connected in ${Date.now() - started} ms (from ${tmpdir()})`);

  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      'create_follow_up',
      'get_overdue_invoices',
      'search_documents',
    ]);
    console.log(`Tools: ${tools.map((t) => t.name).join(', ')}`);

    // B1
    step('B1 "What is our return policy for damaged tiles?"');
    let t = Date.now();
    const b1 = data(
      (await client.callTool({
        name: 'search_documents',
        arguments: { query: 'What is our return policy for damaged tiles?' },
      })) as CallToolResult,
      'B1',
    );
    const first = (b1.results as Data[])[0];
    assert.equal(b1.found, true);
    assert.equal(first?.document, 'Return Policy.pdf');
    assert.match(String(first?.section), /^3\. Damaged or Broken Goods/);
    console.log(
      `  first: ${first?.document} › ${first?.section} (page ${first?.page}, score ${first?.score}) in ${Date.now() - t} ms`,
    );

    // B2
    step('B2 get_overdue_invoices(30)');
    const b2 = data(
      (await client.callTool({
        name: 'get_overdue_invoices',
        arguments: { min_days_overdue: 30 },
      })) as CallToolResult,
      'B2',
    );
    const customers = b2.customers as Data[];
    const expected = [
      ['Shree Ganesh Constructions', '₹4,12,350.00'],
      ['Capital Build Solutions', '₹1,86,400.00'],
      ['Chambal Infrastructure', '₹1,24,750.50'],
      ['Lake City Constructions', '₹98,200.00'],
      ['Pushkar Build Mart', '₹42,600.00'],
    ];
    assert.equal(b2.as_of, AS_OF);
    assert.deepEqual(
      customers.map((c) => [c.customer, c.total_overdue]),
      expected,
    );
    assert.equal(b2.grand_total, '₹8,64,300.50');
    assert.equal(b2.top_overdue_customer, 'Shree Ganesh Constructions');
    const top = customers[0];
    assert.equal(top?.salesperson, 'Ravi Meena');
    assert.equal((top?.invoices as unknown[] | undefined)?.length, 3);
    for (const c of customers) console.log(`  ${c.customer}: ${c.total_overdue}`);
    console.log(`  grand total ${b2.grand_total}, as_of ${b2.as_of}`);

    // B3
    step('B3 follow-up with the top overdue customer for tomorrow (2026-12-15)');
    const before = await followUpCount();
    const args = {
      customer: String(b2.top_overdue_customer),
      // Unique per run, so a record left by an interrupted earlier run can't turn 'saved' into
      // 'already_saved' (the restore in finally is skipped on Ctrl+C).
      note: `Call about the overdue invoices (smoke test ${new Date().toISOString()}).`,
      due_date: '2026-12-15',
    };
    const preview = data(
      (await client.callTool({ name: 'create_follow_up', arguments: args })) as CallToolResult,
      'B3 preview',
    );
    const willSave = preview.will_save as Data;
    assert.equal(preview.status, 'preview');
    assert.equal(willSave.assigned_to, 'Ravi Meena');
    assert.equal(willSave.due_date_display, 'Tue 15 Dec 2026');
    assert.equal(await followUpCount(), before, 'preview must not save anything');
    console.log(
      `  preview: ${willSave.customer}, due ${willSave.due_date_display}, assigned to ${willSave.assigned_to}; file unchanged (${before} records)`,
    );

    const confirmArgs = {
      ...args,
      confirm: true,
      confirmation_token: String(preview.confirmation_token),
    };
    const saved = data(
      (await client.callTool({
        name: 'create_follow_up',
        arguments: confirmArgs,
      })) as CallToolResult,
      'B3 confirm',
    );
    assert.equal(saved.status, 'saved');
    assert.equal(await followUpCount(), before + 1);
    const record = saved.follow_up as Data;
    assert.equal(record.assigned_to, 'Ravi Meena');
    assert.equal(record.due_date, '2026-12-15');
    console.log(`  confirm: saved ${record.id}; file now ${before + 1} records`);

    const again = data(
      (await client.callTool({
        name: 'create_follow_up',
        arguments: confirmArgs,
      })) as CallToolResult,
      'B3 confirm again',
    );
    assert.equal(again.status, 'already_saved');
    assert.equal((again.follow_up as Data).id, record.id);
    assert.equal(await followUpCount(), before + 1);
    console.log('  confirm again: already_saved, same id, no duplicate');

    // B4
    step('B4 "What was our profit last year?"');
    t = Date.now();
    const b4 = data(
      (await client.callTool({
        name: 'search_documents',
        arguments: { query: 'What was our profit last year?' },
      })) as CallToolResult,
      'B4',
    );
    assert.equal(b4.found, false);
    console.log(`  found: false, "${b4.message}" in ${Date.now() - t} ms`);

    console.log('\nSmoke test PASSED: all 4 demo flows work over MCP with the real model.');
  } finally {
    await client.close();
    if (backup === undefined) await rm(FOLLOW_UPS, { force: true });
    else await writeFile(FOLLOW_UPS, backup);
  }
}

main().catch((error: unknown) => {
  console.error(`\nSmoke test FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
