/**
 * The three tools over a real MCP client/server pair (in memory), with the fake embedder.
 * Service-level maths and follow-up rules are covered in invoices/customers/followUps tests;
 * this file checks what a client actually sees: schemas, results, validation and errors.
 */
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runIngest } from '../src/ingest/index.js';
import { UNEXPECTED_ERROR_MESSAGE } from '../src/lib/toolResult.js';
import { NOT_FOUND_MESSAGE } from '../src/services/documentSearch.js';
import { createFakeEmbedder } from '../src/services/fakeEmbedder.js';
import { CONFIRM_MISMATCH_MESSAGE } from '../src/services/followUps.js';
import { openVectorStore } from '../src/services/vectorStore.js';
import { companyPaths } from '../src/tenancy.js';
import { CREATE_FOLLOW_UP } from '../src/tools/createFollowUp.js';
import { GET_OVERDUE_INVOICES } from '../src/tools/getOverdueInvoices.js';
import { SEARCH_DOCUMENTS } from '../src/tools/searchDocuments.js';
import { type Connected, connect, textOf } from './helpers/mcpClient.js';
import {
  addCompany,
  makeDataDir,
  removeDataDir,
  TEST_DOCS,
  testConfig,
} from './helpers/workspace.js';

// Keep test output clean; the logger writes to stderr.
vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

const COMPANY = 'test-co';
const OTHER_COMPANY = 'other-co';
const OTHER_DOCS = ['HR Leave Policy.docx', 'Warranty and Quality Claims.docx'];
const DAMAGED_QUERY = 'damaged broken tiles delivery replacement photos';

interface SearchOutput {
  found: boolean;
  message?: string;
  results: {
    document: string;
    section: string;
    page: number | null;
    text: string;
    score: number;
  }[];
}

let dataDir: string;

beforeAll(async () => {
  dataDir = await makeDataDir();
  await addCompany(dataDir, COMPANY);
  await addCompany(dataDir, OTHER_COMPANY, OTHER_DOCS);
  const embedder = createFakeEmbedder();
  await runIngest(testConfig(dataDir, COMPANY), { embedder });
  await runIngest(testConfig(dataDir, OTHER_COMPANY), { embedder });
}, 60_000);

afterAll(async () => {
  await removeDataDir(dataDir);
});

describe('tool list and metadata', () => {
  let mcp: Connected;
  beforeAll(async () => {
    mcp = await connect(testConfig(dataDir, COMPANY));
  });
  afterAll(async () => mcp.close());

  it('A4: lists exactly the 3 tools', async () => {
    const { tools } = await mcp.client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      [CREATE_FOLLOW_UP, GET_OVERDUE_INVOICES, SEARCH_DOCUMENTS].sort(),
    );
  });

  it('A5: each tool has a description, input and output schemas and annotations', async () => {
    const { tools } = await mcp.client.listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    const expectedInputs: Record<string, string[]> = {
      [SEARCH_DOCUMENTS]: ['query'],
      [GET_OVERDUE_INVOICES]: ['min_days_overdue'],
      [CREATE_FOLLOW_UP]: ['confirm', 'confirmation_token', 'customer', 'due_date', 'note'],
    };
    for (const [name, inputs] of Object.entries(expectedInputs)) {
      const tool = byName.get(name);
      expect(tool?.description?.length, name).toBeGreaterThan(50);
      expect(tool?.description, name).toContain('Test Co');
      expect(Object.keys(tool?.inputSchema.properties ?? {}).sort(), name).toEqual(inputs);
      expect(tool?.outputSchema?.type, name).toBe('object');
      expect(tool?.annotations, name).toBeDefined();
    }
    expect(byName.get(SEARCH_DOCUMENTS)?.inputSchema.required).toEqual(['query']);
    expect(byName.get(SEARCH_DOCUMENTS)?.annotations?.readOnlyHint).toBe(true);
    expect(byName.get(GET_OVERDUE_INVOICES)?.annotations?.readOnlyHint).toBe(true);
    expect(byName.get(CREATE_FOLLOW_UP)?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
  });

  it('A5: the published input schemas carry their limits', async () => {
    const { tools } = await mcp.client.listTools();
    const props = (name: string) =>
      (tools.find((tool) => tool.name === name)?.inputSchema.properties ?? {}) as Record<
        string,
        Record<string, unknown>
      >;
    expect(props(SEARCH_DOCUMENTS).query).toMatchObject({
      type: 'string',
      minLength: 3,
      maxLength: 500,
    });
    expect(props(GET_OVERDUE_INVOICES).min_days_overdue).toMatchObject({
      type: 'integer',
      minimum: 0,
      maximum: 3650,
    });
    const followUp = props(CREATE_FOLLOW_UP);
    expect(followUp.note).toMatchObject({ type: 'string', minLength: 3, maxLength: 500 });
    expect(followUp.due_date).toMatchObject({ type: 'string', pattern: expect.any(String) });
    expect(new RegExp(String(followUp.due_date?.pattern)).test('2026-12-15')).toBe(true);
    expect(new RegExp(String(followUp.due_date?.pattern)).test('15-12-2026')).toBe(false);
  });

  it('grounding wording: search_documents says results are candidates and lists what it does not cover', async () => {
    const { tools } = await mcp.client.listTools();
    const description = tools.find((tool) => tool.name === SEARCH_DOCUMENTS)?.description ?? '';
    expect(description).toMatch(/candidate passages/i);
    expect(description).toMatch(/CANDIDATES ranked by similarity, not answers/);
    for (const notCovered of ['profit', 'revenue', 'salaries', 'stock']) {
      expect(description, notCovered).toContain(notCovered);
    }
    expect(description).toContain('Contains NO financial results');
    expect(description).toContain(
      'For money customers currently owe on unpaid invoices (which is not revenue or profit), use get_overdue_invoices.',
    );
  });

  it('glossary wording: create_follow_up never calls a Follow-up a "task"', async () => {
    const { tools } = await mcp.client.listTools();
    const tool = tools.find((t) => t.name === CREATE_FOLLOW_UP);
    expect(`${tool?.title} ${tool?.description}`).not.toMatch(/\btasks?\b/i);
    expect(tool?.description).toMatch(/^Create a follow-up to contact/);
  });

  it('E22: create_follow_up has no assigned_to input', async () => {
    const { tools } = await mcp.client.listTools();
    const tool = tools.find((t) => t.name === CREATE_FOLLOW_UP);
    expect(Object.keys(tool?.inputSchema.properties ?? {})).not.toContain('assigned_to');
    expect(tool?.inputSchema.required?.slice().sort()).toEqual(['customer', 'due_date', 'note']);
  });

  it('sends instructions that ask for document and section citations', () => {
    expect(mcp.client.getInstructions()).toMatch(/cite the document and section/i);
    expect(mcp.client.getServerVersion()?.name).toBe('mini-ai-brain');
  });
});

describe('search_documents', () => {
  let mcp: Connected;
  beforeAll(async () => {
    mcp = await connect(testConfig(dataDir, COMPANY));
  });
  afterAll(async () => mcp.close());

  it('C22: returns cited passages, Return Policy §3 first for a damaged-goods question', async () => {
    const result = await mcp.call(SEARCH_DOCUMENTS, { query: DAMAGED_QUERY });
    expect(result.isError).toBeFalsy();
    const output = result.structuredContent as unknown as SearchOutput;
    expect(output.found).toBe(true);
    expect(output.results.length).toBeGreaterThan(0);
    expect(output.results.length).toBeLessThanOrEqual(5);
    for (const hit of output.results) {
      expect(TEST_DOCS).toContain(hit.document);
      expect(hit.section).toMatch(/^\d+\. /);
      expect(hit.text.length).toBeGreaterThan(0);
      expect(hit.score).toBeGreaterThanOrEqual(0);
      expect(hit.score).toBeLessThanOrEqual(1);
      if (hit.document.endsWith('.pdf')) expect(typeof hit.page).toBe('number');
      else expect(hit.page).toBeNull();
    }
    const [top] = output.results;
    expect(top?.document).toBe('Return Policy.pdf');
    expect(top?.section).toMatch(/^3\. Damaged or Broken Goods/);
    // The text content (what the LLM reads) carries the same citation.
    expect(textOf(result)).toContain('Return Policy.pdf');
  });

  it('C22: results are sorted by score, highest first', async () => {
    const result = await mcp.call(SEARCH_DOCUMENTS, { query: 'credit period days invoice' });
    const scores = (result.structuredContent as unknown as SearchOutput).results.map(
      (hit) => hit.score,
    );
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it('C22: nothing above MIN_RELEVANCE → found false with a plain message', async () => {
    const strict = await connect(testConfig(dataDir, COMPANY, { MIN_RELEVANCE: '0.99' }));
    try {
      const result = await strict.call(SEARCH_DOCUMENTS, { query: DAMAGED_QUERY });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        found: false,
        message: NOT_FOUND_MESSAGE,
        results: [],
      });
    } finally {
      await strict.close();
    }
  });

  it.each([
    ['C16', { query: '' }, /query must be 3 to 500 characters/],
    ['C17', { query: '   ' }, /query must be 3 to 500 characters/],
    ['C18', { query: 'hi' }, /query must be 3 to 500 characters/],
    ['C19', { query: 'a'.repeat(501) }, /query must be 3 to 500 characters/],
    ['C20', { query: 123 }, /query must be text/],
    ['C21', {}, /query is required/],
  ])('%s: rejects bad input with a readable message', async (_id, args, message) => {
    const result = await mcp.call(SEARCH_DOCUMENTS, args);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/Input validation error/);
    expect(textOf(result)).toMatch(message);
  });

  it('C19: accepts exactly 500 characters', async () => {
    const result = await mcp.call(SEARCH_DOCUMENTS, { query: `tiles ${'a'.repeat(494)}` });
    expect(result.isError).toBeFalsy();
  });
});

describe('get_overdue_invoices', () => {
  let mcp: Connected;
  beforeAll(async () => {
    mcp = await connect(testConfig(dataDir, COMPANY));
  });
  afterAll(async () => mcp.close());

  it('D1/D8: more than 30 days overdue, biggest total first, as_of included', async () => {
    const result = await mcp.call(GET_OVERDUE_INVOICES, { min_days_overdue: 30 });
    expect(result.isError).toBeFalsy();
    const output = result.structuredContent as {
      customers: { customer: string; total_overdue: string }[];
    };
    expect(output).toMatchObject({
      company: COMPANY,
      as_of: '2026-12-14',
      min_days_overdue: 30,
      grand_total: '₹40,000.30',
      customer_count: 3,
      invoice_count: 3,
      top_overdue_customer: 'Beta Builders',
    });
    expect(output.customers.map((c) => [c.customer, c.total_overdue])).toEqual([
      ['Beta Builders', '₹25,000.00'],
      ['Alpha Traders', '₹10,000.10'],
      ['Gamma Cement Co', '₹5,000.20'],
    ]);
  });

  it('D2: no argument means every overdue invoice (min_days_overdue 0)', async () => {
    const result = await mcp.call(GET_OVERDUE_INVOICES, {});
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      min_days_overdue: 0,
      grand_total: '₹47,500.30',
      invoice_count: 4,
    });
  });

  it('D4: nothing past the threshold is an empty, schema-valid result', async () => {
    const result = await mcp.call(GET_OVERDUE_INVOICES, { min_days_overdue: 121 });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      customers: [],
      grand_total: '₹0.00',
      top_overdue_customer: null,
    });
  });

  it.each([
    ['D9', -1, /whole number between 0 and 3650/],
    ['D10', 2.5, /whole number between 0 and 3650/],
    ['D11', 'thirty', /must be a number/],
  ])('%s: rejects min_days_overdue %j with a readable message', async (_id, value, message) => {
    const result = await mcp.call(GET_OVERDUE_INVOICES, { min_days_overdue: value });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(message);
  });
});

describe('create_follow_up', () => {
  let mcp: Connected;
  const followUpsFile = () => companyPaths(testConfig(dataDir, COMPANY)).followUpsFile;
  const savedRecords = async () => JSON.parse(await readFile(followUpsFile(), 'utf8')) as unknown[];
  const BASE = {
    customer: 'Beta Builders',
    note: 'Call about ₹25,000 overdue',
    due_date: '2026-12-15',
  };

  beforeAll(async () => {
    mcp = await connect(testConfig(dataDir, COMPANY));
  });
  afterAll(async () => mcp.close());
  beforeEach(async () => {
    await rm(followUpsFile(), { force: true });
  });

  it('E1 → E2 → E19: preview, confirm, confirm again without a duplicate', async () => {
    const preview = await mcp.call(CREATE_FOLLOW_UP, BASE);
    expect(preview.isError).toBeFalsy();
    const previewOut = preview.structuredContent as { confirmation_token: string };
    expect(previewOut).toMatchObject({
      status: 'preview',
      company: COMPANY,
      as_of: '2026-12-14',
      will_save: { ...BASE, due_date_display: 'Tue 15 Dec 2026', assigned_to: 'Neha' },
    });
    expect(previewOut.confirmation_token).toMatch(/\S/);
    expect(existsSync(followUpsFile())).toBe(false);

    const confirmArgs = {
      ...BASE,
      confirm: true,
      confirmation_token: previewOut.confirmation_token,
    };
    const saved = await mcp.call(CREATE_FOLLOW_UP, confirmArgs);
    expect(saved.isError).toBeFalsy();
    const savedOut = saved.structuredContent as { follow_up: { id: string } };
    expect(savedOut).toMatchObject({
      status: 'saved',
      follow_up: {
        company_id: COMPANY,
        customer: 'Beta Builders',
        assigned_to: 'Neha',
        status: 'open',
        due_date: '2026-12-15',
        confirmation_token: previewOut.confirmation_token,
      },
    });
    expect(savedOut.follow_up.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await savedRecords()).toHaveLength(1);

    const again = await mcp.call(CREATE_FOLLOW_UP, confirmArgs);
    expect(again.isError).toBeFalsy();
    expect(again.structuredContent).toMatchObject({
      status: 'already_saved',
      follow_up: { id: savedOut.follow_up.id },
    });
    expect(await savedRecords()).toHaveLength(1);
  });

  it('E3: confirm without a token is refused and saves nothing', async () => {
    const result = await mcp.call(CREATE_FOLLOW_UP, { ...BASE, confirm: true });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/^Preview first/);
    expect(existsSync(followUpsFile())).toBe(false);
  });

  it('E5: a token from a preview with a different note is refused', async () => {
    const preview = await mcp.call(CREATE_FOLLOW_UP, BASE);
    const { confirmation_token } = preview.structuredContent as { confirmation_token: string };
    const result = await mcp.call(CREATE_FOLLOW_UP, {
      ...BASE,
      note: 'Visit the site instead',
      confirm: true,
      confirmation_token,
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(CONFIRM_MISMATCH_MESSAGE);
    expect(existsSync(followUpsFile())).toBe(false);
  });

  it('E5: a confirm with a reworded note gets the "exactly as in the preview" refusal over MCP', async () => {
    const preview = await mcp.call(CREATE_FOLLOW_UP, BASE);
    expect(preview.isError).toBeFalsy();
    const { confirmation_token } = preview.structuredContent as { confirmation_token: string };
    const result = await mcp.call(CREATE_FOLLOW_UP, {
      ...BASE,
      note: 'Call them about the ₹25,000 overdue',
      confirm: true,
      confirmation_token,
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      'Nothing was saved: these details do not match the preview, or the preview is out of date. The customer, note and due date must be exactly as in the preview (the note word for word), with its confirmation_token. Please preview again with the details you want to save.',
    );
    expect(existsSync(followUpsFile())).toBe(false);
  });

  it('E7: a misspelt customer gets a "Did you mean" suggestion', async () => {
    const result = await mcp.call(CREATE_FOLLOW_UP, { ...BASE, customer: 'Beta Bilders' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Did you mean');
    expect(textOf(result)).toContain('Beta Builders');
  });

  it('E9: a due date in the past is refused', async () => {
    const result = await mcp.call(CREATE_FOLLOW_UP, { ...BASE, due_date: '2026-12-13' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/in the past/);
  });

  it.each([['15/12/2026'], ['tomorrow']])(
    'E11: due_date %j is refused with the YYYY-MM-DD hint',
    async (dueDate) => {
      const result = await mcp.call(CREATE_FOLLOW_UP, { ...BASE, due_date: dueDate });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/YYYY-MM-DD/);
    },
  );

  it.each([[''], ['ok']])('E12: note %j is refused (3 to 500 characters)', async (note) => {
    const result = await mcp.call(CREATE_FOLLOW_UP, { ...BASE, note });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/note must be 3 to 500 characters/);
  });

  it('E21: a customer with no invoices can get a follow-up, assigned to their salesperson', async () => {
    const result = await mcp.call(CREATE_FOLLOW_UP, { ...BASE, customer: 'Delta Tiles' });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      status: 'preview',
      will_save: { customer: 'Delta Tiles', assigned_to: 'Amit' },
    });
  });

  it('E22: an assigned_to sent by the client is ignored; the salesperson comes from the records', async () => {
    const preview = await mcp.call(CREATE_FOLLOW_UP, { ...BASE, assigned_to: 'Mallory' });
    expect(preview.isError).toBeFalsy();
    const out = preview.structuredContent as {
      will_save: { assigned_to: string };
      confirmation_token: string;
    };
    expect(out.will_save.assigned_to).toBe('Neha');

    const saved = await mcp.call(CREATE_FOLLOW_UP, {
      ...BASE,
      assigned_to: 'Mallory',
      confirm: true,
      confirmation_token: out.confirmation_token,
    });
    expect(saved.isError).toBeFalsy();
    expect(saved.structuredContent).toMatchObject({
      status: 'saved',
      follow_up: { assigned_to: 'Neha' },
    });
    expect(JSON.stringify(await savedRecords())).not.toContain('Mallory');
  });
});

describe('errors and robustness', () => {
  it('G3: before ingest, search says to run `npm run ingest` and the server keeps working', async () => {
    await addCompany(dataDir, 'fresh-co');
    const mcp = await connect(testConfig(dataDir, 'fresh-co'));
    try {
      const search = await mcp.call(SEARCH_DOCUMENTS, { query: DAMAGED_QUERY });
      expect(search.isError).toBe(true);
      expect(textOf(search)).toContain('npm run ingest');

      const overdue = await mcp.call(GET_OVERDUE_INVOICES, { min_days_overdue: 30 });
      expect(overdue.isError).toBeFalsy();
      expect(overdue.structuredContent).toMatchObject({ grand_total: '₹40,000.30' });

      // Ingest while the server runs: the next search sees the new index without a restart.
      await runIngest(testConfig(dataDir, 'fresh-co'), { embedder: createFakeEmbedder() });
      const retry = await mcp.call(SEARCH_DOCUMENTS, { query: DAMAGED_QUERY });
      expect(retry.isError).toBeFalsy();
      expect(retry.structuredContent).toMatchObject({ found: true });
    } finally {
      await mcp.close();
    }
  });

  it('G5b: with the JSON store, search still finds Return Policy §3 first', async () => {
    await addCompany(dataDir, 'json-co');
    const config = testConfig(dataDir, 'json-co');
    const summary = await runIngest(config, { embedder: createFakeEmbedder(), forceJson: true });
    expect(summary.store).toBe('json');

    const paths = companyPaths(config);
    expect(existsSync(paths.jsonVectorFile)).toBe(true);
    const mcp = await connect(config, {
      openStore: () => openVectorStore(paths, { forceJson: true }),
    });
    try {
      const result = await mcp.call(SEARCH_DOCUMENTS, { query: DAMAGED_QUERY });
      expect(result.isError).toBeFalsy();
      const [top] = (result.structuredContent as unknown as SearchOutput).results;
      expect(top?.document).toBe('Return Policy.pdf');
      expect(top?.section).toMatch(/^3\. Damaged or Broken Goods/);
    } finally {
      await mcp.close();
    }
  });

  it('G5: an unexpected error gives a generic message, never the details', async () => {
    const mcp = await connect(testConfig(dataDir, COMPANY), {
      openStore: async () => {
        throw new Error('boom at C:\\secret\\index.lance');
      },
    });
    try {
      const result = await mcp.call(SEARCH_DOCUMENTS, { query: DAMAGED_QUERY });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(UNEXPECTED_ERROR_MESSAGE);
      expect(JSON.stringify(result)).not.toMatch(/secret|boom|\bat /);
    } finally {
      await mcp.close();
    }
  });

  it('G4: a missing invoices.csv is a clear error, not a crash', async () => {
    await addCompany(dataDir, 'no-invoices-co', []);
    await rm(companyPaths(testConfig(dataDir, 'no-invoices-co')).invoicesCsv);
    const mcp = await connect(testConfig(dataDir, 'no-invoices-co'));
    try {
      const result = await mcp.call(GET_OVERDUE_INVOICES, {});
      expect(result.isError).toBe(true);
      expect(textOf(result)).not.toBe(UNEXPECTED_ERROR_MESSAGE);
      expect(textOf(result)).toMatch(/invoice/i);
    } finally {
      await mcp.close();
    }
  });
});

describe('F5: company isolation', () => {
  const OTHER_QUERY = 'warranty claim manufacturing defect after installation casual leave';

  it("a server for one company never returns another company's documents", async () => {
    const mcp = await connect(testConfig(dataDir, COMPANY));
    try {
      const result = await mcp.call(SEARCH_DOCUMENTS, { query: OTHER_QUERY });
      const { results } = result.structuredContent as unknown as SearchOutput;
      expect(results.length).toBeGreaterThan(0);
      for (const hit of results) expect(TEST_DOCS).toContain(hit.document);
    } finally {
      await mcp.close();
    }
  });

  it("the other company's server does find its own documents (so the check above is real)", async () => {
    const mcp = await connect(testConfig(dataDir, OTHER_COMPANY));
    try {
      const result = await mcp.call(SEARCH_DOCUMENTS, { query: OTHER_QUERY });
      const { results } = result.structuredContent as unknown as SearchOutput;
      expect(results.length).toBeGreaterThan(0);
      for (const hit of results) expect(OTHER_DOCS).toContain(hit.document);
      expect(result.structuredContent).toMatchObject({ company: OTHER_COMPANY });
    } finally {
      await mcp.close();
    }
  });
});
