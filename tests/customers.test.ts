/**
 * Customer records: loading customers.csv and finding a Customer by name (TEST_CASES §E: E6–E8).
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundError, ValidationError } from '../src/lib/errors.js';
import { PROJECT_ROOT } from '../src/lib/paths.js';
import { type Customer, findCustomer, loadCustomers } from '../src/services/customers.js';
import { companyPaths } from '../src/tenancy.js';

const fixturePaths = companyPaths({
  companyId: 'test-co',
  dataDir: join(PROJECT_ROOT, 'tests', 'fixtures', 'records'),
});

const tempDirs: string[] = [];
afterEach(async () => {
  for (const dir of tempDirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A company folder in a temp dir; writes customers.csv when text is given. */
async function tempCompany(customersCsv?: string) {
  const dataDir = await mkdtemp(join(tmpdir(), 'mini-ai-brain-customers-'));
  tempDirs.push(dataDir);
  const paths = companyPaths({ companyId: 'temp-co', dataDir });
  await mkdir(paths.root);
  if (customersCsv !== undefined) await writeFile(paths.customersCsv, customersCsv);
  return paths;
}

describe('loadCustomers', () => {
  it('reads the fixture with money in paise', async () => {
    const { customers, skippedRows } = await loadCustomers(fixturePaths);
    expect(skippedRows).toBe(0);
    expect(customers.map((c) => c.name)).toEqual([
      'Alpha Traders',
      'Beta Builders',
      'Gamma Cement Co',
      'Delta Tiles',
    ]);
    expect(customers[1]).toEqual({
      name: 'Beta Builders',
      city: 'Delhi',
      creditLimitPaise: 50_000_000,
      salesperson: 'Neha',
      creditDays: 45,
    });
  });

  it('skips and counts bad or repeated rows, keeping the rest', async () => {
    const paths = await tempCompany(
      [
        'name,city,credit_limit,salesperson,credit_days',
        'Good One,Jaipur,1000,Ravi,30',
        'No Limit,Jaipur,abc,Ravi,30',
        ',Jaipur,1000,Ravi,30',
        'Bad Days,Jaipur,1000,Ravi,thirty',
        'Too,Many,1000,Ravi,30,extra',
        'good  one,Kota,2000,Neha,45',
        '',
      ].join('\n'),
    );
    const { customers, skippedRows } = await loadCustomers(paths);
    expect(customers.map((c) => c.name)).toEqual(['Good One']);
    expect(skippedRows).toBe(5);
  });

  it('missing file → NotFoundError without a path in the message', async () => {
    const paths = await tempCompany();
    const error = await loadCustomers(paths).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as Error).message).toMatch(/customer data was not found/);
    expect((error as Error).message).not.toContain(paths.root);
  });
});

describe('findCustomer', () => {
  let customers: Customer[];
  beforeAll(async () => {
    customers = (await loadCustomers(fixturePaths)).customers;
  });

  it('finds an exact name', () => {
    expect(findCustomer(customers, 'Beta Builders').name).toBe('Beta Builders');
  });

  it('E6: ignores case and extra spaces ("beta  builders")', () => {
    expect(findCustomer(customers, '  beta  builders ').name).toBe('Beta Builders');
    expect(findCustomer(customers, 'GAMMA CEMENT CO').salesperson).toBe('Ravi');
  });

  it('E7: a typo suggests the closest name', () => {
    expect(() => findCustomer(customers, 'Beta Bilders')).toThrow(
      new NotFoundError('Customer "Beta Bilders" not found. Did you mean: Beta Builders?'),
    );
  });

  it('suggests a customer whose name contains a partial name', () => {
    expect(() => findCustomer(customers, 'beta')).toThrow(/Did you mean: Beta Builders\?/);
  });

  it('E8: nothing close → lists the known customers', () => {
    expect(() => findCustomer(customers, 'Unknown Pvt Ltd')).toThrow(
      new NotFoundError(
        'Customer "Unknown Pvt Ltd" not found. Known customers: Alpha Traders, Beta Builders, Delta Tiles, Gamma Cement Co.',
      ),
    );
  });

  it('rejects an empty name', () => {
    expect(() => findCustomer(customers, '   ')).toThrow(ValidationError);
  });
});
