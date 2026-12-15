import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createServer, serverInstructions } from '../src/server.js';

describe('serverInstructions', () => {
  const text = serverInstructions('Sharma Building Supplies');

  it('names the company', () => {
    expect(text).toContain('Sharma Building Supplies');
  });

  it('covers the rules the demo depends on', () => {
    expect(text).toMatch(/cite the document and section/i);
    expect(text).toMatch(/profit/i);
    expect(text).toMatch(/never present invoice totals as profit or revenue/i);
    expect(text).toMatch(/preview/i);
  });

  it('grounding wording: keeps the Q49 candidate-passages rule and the do-not-know rules', () => {
    expect(text).toContain(
      'search_documents returns candidate passages: answer only from a passage that actually contains the answer; if none does, say the documents do not contain it.',
    );
    expect(text).toContain('never present invoice totals as profit or revenue');
    expect(text).toContain('offer only help these tools can actually give');
  });
});

describe('createServer', () => {
  it('builds without connecting (importing server.ts must not start it)', () => {
    expect(createServer(loadConfig({}))).toBeDefined();
  });
});
