/**
 * Overdue report (TEST_CASES §D) on the hand-checked fixture, plus the real sample data (B2).
 * As-of date 2026-12-14. Days overdue: T1 = 30, T2 = 31, T3 = 74, T4 paid, T5 = 0, T6 = 121.
 */
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NotFoundError, ValidationError } from '../src/lib/errors.js';
import { parseRupeesToPaise, sumPaise } from '../src/lib/money.js';
import { PROJECT_ROOT } from '../src/lib/paths.js';
import { loadCustomers } from '../src/services/customers.js';
import {
  computeOverdue,
  getOverdueReport,
  loadInvoices,
  type OverdueReport,
} from '../src/services/invoices.js';
import { companyPaths } from '../src/tenancy.js';

const AS_OF = '2026-12-14';
const fixturePaths = companyPaths({
  companyId: 'test-co',
  dataDir: join(PROJECT_ROOT, 'tests', 'fixtures', 'records'),
});
const realPaths = companyPaths({
  companyId: 'sharma-building-supplies',
  dataDir: join(PROJECT_ROOT, 'data'),
});

const INVOICE_HEADER = 'invoice_no,customer,date,amount,due_date,paid';

const tempDirs: string[] = [];
afterEach(async () => {
  for (const dir of tempDirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A temp company with the fixture customers.csv and the given invoices.csv text (if any). */
async function tempCompany(invoiceLines?: string[]) {
  const dataDir = await mkdtemp(join(tmpdir(), 'mini-ai-brain-invoices-'));
  tempDirs.push(dataDir);
  const paths = companyPaths({ companyId: 'temp-co', dataDir });
  await mkdir(paths.root);
  await copyFile(fixturePaths.customersCsv, paths.customersCsv);
  if (invoiceLines) await writeFile(paths.invoicesCsv, `${invoiceLines.join('\n')}\n`);
  return paths;
}

const summary = (report: OverdueReport) =>
  report.customers.map((c) => [c.customer, c.total_overdue, c.invoices.map((i) => i.invoice_no)]);

describe('get_overdue_invoices on the fixture (TEST_CASES §D)', () => {
  it('D1: more than 30 days is strict (T1 at exactly 30 days is excluded)', async () => {
    const report = await getOverdueReport(fixturePaths, AS_OF, 30);
    expect(summary(report)).toEqual([
      ['Beta Builders', '₹25,000.00', ['INV-T3']],
      ['Alpha Traders', '₹10,000.10', ['INV-T2']],
      ['Gamma Cement Co', '₹5,000.20', ['INV-T6']],
    ]);
    expect(report.grand_total).toBe('₹40,000.30');
    expect(report.customer_count).toBe(3);
    expect(report.invoice_count).toBe(3);
    expect(report.customers.map((c) => c.max_days_overdue)).toEqual([74, 31, 121]);
    expect(report.message).toBeUndefined();
  });

  it('D2: min 0 leaves out T5 (due today) and T4 (paid)', async () => {
    const report = await getOverdueReport(fixturePaths, AS_OF, 0);
    expect(summary(report)).toEqual([
      ['Beta Builders', '₹25,000.00', ['INV-T3']],
      ['Alpha Traders', '₹17,500.10', ['INV-T2', 'INV-T1']],
      ['Gamma Cement Co', '₹5,000.20', ['INV-T6']],
    ]);
    expect(report.grand_total).toBe('₹47,500.30');
    expect(report.invoice_count).toBe(4);
    // Invoices within a customer: most Days overdue first.
    expect(report.customers[1]?.invoices.map((i) => i.days_overdue)).toEqual([31, 30]);
  });

  it('D3: min 100 leaves only Gamma', async () => {
    const report = await getOverdueReport(fixturePaths, AS_OF, 100);
    expect(summary(report)).toEqual([['Gamma Cement Co', '₹5,000.20', ['INV-T6']]]);
    expect(report.grand_total).toBe('₹5,000.20');
  });

  it('D4: min 121 is empty, ₹0.00, with a friendly message', async () => {
    const report = await getOverdueReport(fixturePaths, AS_OF, 121);
    expect(report.customers).toEqual([]);
    expect(report.customer_count).toBe(0);
    expect(report.invoice_count).toBe(0);
    expect(report.grand_total).toBe('₹0.00');
    expect(report.top_overdue_customer).toBeNull();
    expect(report.message).toBe('No invoices are more than 121 days overdue as of 2026-12-14.');
  });

  it('D5: totals are exact in paise (no 40000.299999)', async () => {
    const report = await getOverdueReport(fixturePaths, AS_OF, 30);
    const { invoices } = await loadInvoices(fixturePaths);
    const amounts = invoices.filter((i) => ['INV-T2', 'INV-T3', 'INV-T6'].includes(i.invoiceNo));
    expect(amounts.map((i) => i.amountPaise)).toEqual([1_000_010, 2_500_000, 500_020]);
    expect(report.grand_total).toBe('₹40,000.30');
  });

  it('D6: sorted by total overdue; top overdue customer = Beta Builders', async () => {
    const report = await getOverdueReport(fixturePaths, AS_OF, 30);
    expect(report.top_overdue_customer).toBe('Beta Builders');
    expect(report.customers[0]?.customer).toBe('Beta Builders');
  });

  it('D6: a tie on total goes to the most Days overdue', () => {
    const report = computeOverdue({
      companyId: 'test-co',
      asOf: AS_OF,
      minDaysOverdue: 0,
      skippedRows: 0,
      customers: [],
      invoices: [
        {
          invoiceNo: 'A',
          customer: 'Aaa',
          date: '2026-10-01',
          amountPaise: 100,
          dueDate: '2026-12-01',
          paid: false,
        },
        {
          invoiceNo: 'B',
          customer: 'Bbb',
          date: '2026-09-01',
          amountPaise: 100,
          dueDate: '2026-11-01',
          paid: false,
        },
      ],
    });
    expect(report.top_overdue_customer).toBe('Bbb');
  });

  it('D7: joins city, credit limit and salesperson; output shape per PRD §6.2', async () => {
    const report = await getOverdueReport(fixturePaths, AS_OF, 30);
    expect(report).toEqual({
      company: 'test-co',
      as_of: '2026-12-14',
      min_days_overdue: 30,
      customer_count: 3,
      invoice_count: 3,
      grand_total: '₹40,000.30',
      top_overdue_customer: 'Beta Builders',
      skipped_rows: 0,
      customers: [
        {
          customer: 'Beta Builders',
          city: 'Delhi',
          salesperson: 'Neha',
          credit_limit: '₹5,00,000.00',
          total_overdue: '₹25,000.00',
          max_days_overdue: 74,
          invoices: [
            {
              invoice_no: 'INV-T3',
              amount: '₹25,000.00',
              due_date: '2026-10-01',
              days_overdue: 74,
            },
          ],
        },
        {
          customer: 'Alpha Traders',
          city: 'Jaipur',
          salesperson: 'Ravi',
          credit_limit: '₹2,00,000.00',
          total_overdue: '₹10,000.10',
          max_days_overdue: 31,
          invoices: [
            {
              invoice_no: 'INV-T2',
              amount: '₹10,000.10',
              due_date: '2026-11-13',
              days_overdue: 31,
            },
          ],
        },
        {
          customer: 'Gamma Cement Co',
          city: 'Kota',
          salesperson: 'Ravi',
          credit_limit: '₹1,00,000.00',
          total_overdue: '₹5,000.20',
          max_days_overdue: 121,
          invoices: [
            {
              invoice_no: 'INV-T6',
              amount: '₹5,000.20',
              due_date: '2026-08-15',
              days_overdue: 121,
            },
          ],
        },
      ],
    });
  });

  it.each([
    [-1, /between 0 and 3650/],
    [2.5, /whole number/],
    [3651, /between 0 and 3650/],
    [Number.NaN, /must be a number/],
  ])('D9/D10: min_days_overdue %s is refused', async (value, message) => {
    await expect(getOverdueReport(fixturePaths, AS_OF, value)).rejects.toThrow(ValidationError);
    await expect(getOverdueReport(fixturePaths, AS_OF, value)).rejects.toThrow(message);
  });

  it('accepts the bounds 0 and 3650', async () => {
    expect((await getOverdueReport(fixturePaths, AS_OF, 3650)).customers).toEqual([]);
    expect((await getOverdueReport(fixturePaths, AS_OF, 0)).customer_count).toBe(3);
  });

  it('D12: bad rows are skipped and reported; the rest still works', async () => {
    const paths = await tempCompany([
      INVOICE_HEADER,
      'INV-T3,Beta Builders,2026-08-17,25000.00,2026-10-01,no',
      'INV-X1,Beta Builders,2026-08-17,abc,2026-10-01,no',
      'INV-X2,Beta Builders,2026-08-17,100.00,32-13-2026,no',
      'INV-X3,Beta Builders,2026-08-17,100.00,2026-02-30,no',
      'INV-X4,Beta Builders,2026-08-17,100.00,2026-10-01,maybe',
      'INV-X5,Beta Builders,2026-08-17,100.00,2026-10-01',
      'INV-T3,Beta Builders,2026-08-17,25000.00,2026-10-01,no',
    ]);
    const { skippedRows } = await loadInvoices(paths);
    expect(skippedRows).toBe(6);
    const report = await getOverdueReport(paths, AS_OF, 30);
    expect(report.skipped_rows).toBe(6);
    expect(report.grand_total).toBe('₹25,000.00');
    expect(report.message).toBe(
      '6 row(s) in the customer/invoice files were skipped (unreadable or duplicate) and left out of the totals.',
    );
  });

  it('D13: paid is read case- and space-insensitively', async () => {
    const paths = await tempCompany([
      INVOICE_HEADER,
      'INV-1,Beta Builders,2026-08-17,100.00,2026-10-01, Yes ',
      'INV-2,Beta Builders,2026-08-17,200.00,2026-10-01,NO',
      'INV-3,Beta Builders,2026-08-17,300.00,2026-10-01,no',
      'INV-4,Beta Builders,2026-08-17,400.00,2026-10-01,YES',
    ]);
    const { invoices, skippedRows } = await loadInvoices(paths);
    expect(skippedRows).toBe(0);
    expect(invoices.map((i) => i.paid)).toEqual([true, false, false, true]);
    expect((await getOverdueReport(paths, AS_OF, 0)).grand_total).toBe('₹500.00');
  });

  it('D14: an invoice customer missing from customers.csv is listed as unknown', async () => {
    const paths = await tempCompany([
      INVOICE_HEADER,
      'INV-1,Mystery Mart,2026-08-17,100.00,2026-10-01,no',
      'INV-2,beta  builders,2026-08-17,200.00,2026-10-01,no',
    ]);
    const report = await getOverdueReport(paths, AS_OF, 0);
    expect(
      report.customers.map((c) => [c.customer, c.city, c.salesperson, c.credit_limit]),
    ).toEqual([
      ['Beta Builders', 'Delhi', 'Neha', '₹5,00,000.00'],
      ['Mystery Mart', 'unknown', 'unknown', 'unknown'],
    ]);
  });

  it('D15: a customer with no invoices (Delta Tiles) never appears', async () => {
    const report = await getOverdueReport(fixturePaths, AS_OF, 0);
    expect(report.customers.map((c) => c.customer)).not.toContain('Delta Tiles');
    expect(report.customer_count).toBe(3);
  });

  it('min 0 with nothing overdue says so plainly', async () => {
    const paths = await tempCompany([INVOICE_HEADER]);
    const report = await getOverdueReport(paths, AS_OF, 0);
    expect(report.message).toBe('No invoices are overdue as of 2026-12-14.');
    expect(report.grand_total).toBe('₹0.00');
  });

  it('G4: a missing invoices.csv gives a clear "invoice data not found" error', async () => {
    const paths = await tempCompany();
    const error = await getOverdueReport(paths, AS_OF, 30).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as Error).message).toMatch(/invoice data was not found/);
    expect((error as Error).message).not.toContain(paths.root);
  });

  it('refuses an invalid As-of date', () => {
    expect(() =>
      computeOverdue({
        companyId: 'x',
        asOf: '2026-02-30',
        minDaysOverdue: 0,
        invoices: [],
        customers: [],
        skippedRows: 0,
      }),
    ).toThrow(ValidationError);
  });
});

describe('real sample data (data/sharma-building-supplies)', () => {
  it('B2: real data, more than 30 days overdue on 2026-12-14', async () => {
    const report = await getOverdueReport(realPaths, AS_OF, 30);
    expect(report.customers.map((c) => [c.customer, c.total_overdue])).toEqual([
      ['Shree Ganesh Constructions', '₹4,12,350.00'],
      ['Capital Build Solutions', '₹1,86,400.00'],
      ['Chambal Infrastructure', '₹1,24,750.50'],
      ['Lake City Constructions', '₹98,200.00'],
      ['Pushkar Build Mart', '₹42,600.00'],
    ]);
    expect(report.grand_total).toBe('₹8,64,300.50');
    expect(report.top_overdue_customer).toBe('Shree Ganesh Constructions');
    expect(report.customers[0]?.salesperson).toBe('Ravi Meena');
    expect(report.customers[0]?.invoices).toHaveLength(3);
    expect(report.skipped_rows).toBe(0);
  });

  it('grand-total check: grand total = sum of customer totals = sum of invoice lines', async () => {
    const report = await getOverdueReport(realPaths, AS_OF, 0);
    const paise = (inr: string) => parseRupeesToPaise(inr.replace('₹', ''));
    const grand = paise(report.grand_total);
    expect(sumPaise(report.customers.map((c) => paise(c.total_overdue)))).toBe(grand);
    const lines = report.customers.flatMap((c) => c.invoices);
    expect(lines).toHaveLength(report.invoice_count);
    expect(sumPaise(lines.map((line) => paise(line.amount)))).toBe(grand);
  });

  it('the invoice due exactly on 2026-12-14 is not overdue, even with min 0', async () => {
    const { invoices } = await loadInvoices(realPaths);
    const dueToday = invoices.filter((i) => i.dueDate === AS_OF && !i.paid);
    expect(dueToday.map((i) => i.invoiceNo)).toEqual(['INV-2026-0150']);

    const report = await getOverdueReport(realPaths, AS_OF, 0);
    const listed = report.customers.flatMap((c) => c.invoices.map((i) => i.invoice_no));
    expect(listed).not.toContain('INV-2026-0150');
    expect(listed.length).toBeGreaterThan(0);
  });

  it('every real invoice customer is a known customer (no "unknown" rows)', async () => {
    const { customers } = await loadCustomers(realPaths);
    const report = await getOverdueReport(realPaths, AS_OF, 0);
    expect(customers.length).toBeGreaterThan(0);
    expect(report.customers.every((c) => c.city !== 'unknown')).toBe(true);
  });
});
