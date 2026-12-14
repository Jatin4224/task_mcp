/**
 * Generates the fictional data for Sharma Building Supplies (DECISIONS Q1, Q19–Q26, Q33–Q35):
 * 8 documents (PDF + DOCX), customers.csv and invoices.csv.
 *
 * The output is committed to the repo, so reviewers never need to run this.
 * Run: npm run generate-data
 */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_COMPANY_ID } from '../src/config.js';
import { daysBetween } from '../src/lib/dates.js';
import { PROJECT_ROOT } from '../src/lib/paths.js';
import { DOCUMENTS } from './sample-data/documents.js';
import {
  buildInvoices,
  CUSTOMERS,
  customersCsv,
  DEMO_AS_OF,
  type Invoice,
  invoicesCsv,
} from './sample-data/records.js';
import { writeDocx, writePdf } from './sample-data/writers.js';

const companyDir = join(PROJECT_ROOT, 'data', DEFAULT_COMPANY_ID);
const docsDir = join(companyDir, 'docs');

/** Stops with an error if the data breaks a rule from DECISIONS.md. */
function checkRules(invoices: Invoice[]): string[] {
  const problems: string[] = [];
  const unpaidShare = invoices.filter((i) => !i.paid).length / invoices.length;
  if (invoices.length < 140 || invoices.length > 160) {
    problems.push(`expected about 150 invoices, got ${invoices.length}`);
  }
  if (unpaidShare < 0.15 || unpaidShare > 0.2) {
    problems.push(`unpaid share must be 15–20%, got ${(unpaidShare * 100).toFixed(1)}%`);
  }

  const overdueTotals = new Map<string, number>();
  for (const inv of invoices) {
    if (!inv.paid && daysBetween(inv.dueDate, DEMO_AS_OF) > 30) {
      overdueTotals.set(inv.customer, (overdueTotals.get(inv.customer) ?? 0) + inv.amountPaise);
    }
  }
  if (overdueTotals.size < 4 || overdueTotals.size > 6) {
    problems.push(`need 4–6 customers more than 30 days overdue, got ${overdueTotals.size}`);
  }
  const ranked = [...overdueTotals.values()].sort((a, b) => b - a);
  if ((ranked[0] ?? 0) === (ranked[1] ?? 0)) problems.push('no single top overdue customer');
  return problems;
}

async function main(): Promise<void> {
  await mkdir(docsDir, { recursive: true });
  for (const file of await readdir(docsDir)) {
    if (/\.(pdf|docx)$/i.test(file) || file === '.gitkeep') await rm(join(docsDir, file));
  }

  for (const doc of DOCUMENTS) {
    const outPath = join(docsDir, doc.fileName);
    if (doc.format === 'pdf') await writePdf(doc, outPath);
    else await writeDocx(doc, outPath);
  }

  const invoices = buildInvoices();
  const problems = checkRules(invoices);
  if (problems.length > 0)
    throw new Error(`Sample data breaks the rules:\n- ${problems.join('\n- ')}`);

  await writeFile(join(companyDir, 'customers.csv'), customersCsv(CUSTOMERS));
  await writeFile(join(companyDir, 'invoices.csv'), invoicesCsv(invoices));

  const unpaid = invoices.filter((i) => !i.paid).length;
  console.log(`Wrote ${DOCUMENTS.length} documents to ${docsDir}`);
  console.log(
    `Wrote ${CUSTOMERS.length} customers and ${invoices.length} invoices (${unpaid} unpaid, ${((unpaid / invoices.length) * 100).toFixed(1)}%)`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
