import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigError, NotFoundError } from '../src/lib/errors.js';
import { assertCompanyExists, companyDisplayName, companyPaths } from '../src/tenancy.js';

let dataDir: string;

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'mini-ai-brain-'));
  await mkdir(join(dataDir, 'acme-co'));
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe('companyPaths', () => {
  it('puts every file inside the company folder', () => {
    const paths = companyPaths({ companyId: 'acme-co', dataDir });
    const root = join(dataDir, 'acme-co');
    expect(paths).toEqual({
      companyId: 'acme-co',
      root,
      docsDir: join(root, 'docs'),
      customersCsv: join(root, 'customers.csv'),
      invoicesCsv: join(root, 'invoices.csv'),
      followUpsFile: join(root, 'followups.json'),
      lanceDir: join(root, '.lancedb'),
      jsonVectorFile: join(root, 'vectors.json'),
    });
  });

  it('keeps two companies fully apart (F3/F4)', () => {
    const a = companyPaths({ companyId: 'company-a', dataDir });
    const b = companyPaths({ companyId: 'company-b', dataDir });
    for (const key of ['docsDir', 'customersCsv', 'followUpsFile', 'lanceDir'] as const) {
      expect(a[key]).not.toBe(b[key]);
    }
  });

  it('refuses an id that escapes the data folder, even if validation was skipped', () => {
    expect(() => companyPaths({ companyId: '../outside', dataDir })).toThrow(ConfigError);
    expect(() => companyPaths({ companyId: '', dataDir })).toThrow(ConfigError);
  });
});

describe('assertCompanyExists', () => {
  it('passes for an existing company folder', async () => {
    await expect(
      assertCompanyExists(companyPaths({ companyId: 'acme-co', dataDir })),
    ).resolves.toBeUndefined();
  });

  it('fails clearly for a missing company folder (F2)', async () => {
    await expect(
      assertCompanyExists(companyPaths({ companyId: 'no-such-company', dataDir })),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('companyDisplayName', () => {
  it('turns an id into a readable name', () => {
    expect(companyDisplayName('sharma-building-supplies')).toBe('Sharma Building Supplies');
  });
});
