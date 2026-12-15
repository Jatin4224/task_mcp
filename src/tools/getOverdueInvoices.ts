import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { todayIso } from '../lib/dates.js';
import { runTool } from '../lib/toolResult.js';
import { getOverdueReport, MAX_MIN_DAYS_OVERDUE } from '../services/invoices.js';
import type { ToolContext } from './context.js';

export const GET_OVERDUE_INVOICES = 'get_overdue_invoices';

const RANGE_MESSAGE = `min_days_overdue must be a whole number between 0 and ${MAX_MIN_DAYS_OVERDUE}.`;

const inputSchema = {
  min_days_overdue: z
    .number({ error: 'min_days_overdue must be a number (e.g. 30), not text.' })
    .int(RANGE_MESSAGE)
    .min(0, RANGE_MESSAGE)
    .max(MAX_MIN_DAYS_OVERDUE, RANGE_MESSAGE)
    .default(0)
    .describe(
      'Only include invoices MORE than this many days overdue (strictly greater). "More than 30 days overdue" → 30. Default 0 = every overdue invoice.',
    ),
};

const invoiceLine = z.object({
  invoice_no: z.string(),
  amount: z.string(),
  due_date: z.string(),
  days_overdue: z.number(),
});

const outputSchema = {
  company: z.string(),
  as_of: z.string(),
  min_days_overdue: z.number(),
  customer_count: z.number(),
  invoice_count: z.number(),
  grand_total: z.string(),
  top_overdue_customer: z.string().nullable(),
  customers: z.array(
    z.object({
      customer: z.string(),
      city: z.string(),
      salesperson: z.string(),
      credit_limit: z.string(),
      total_overdue: z.string(),
      max_days_overdue: z.number(),
      invoices: z.array(invoiceLine),
    }),
  ),
  skipped_rows: z.number(),
  message: z.string().optional(),
};

export function registerGetOverdueInvoices(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    GET_OVERDUE_INVOICES,
    {
      title: 'Overdue invoices by customer',
      description: [
        `List ${ctx.companyName}'s unpaid invoices that are past their due date, grouped by customer (with city, credit limit and salesperson), sorted by total overdue amount, highest first.`,
        'An invoice is overdue when it is unpaid and its due date is before the as_of date; days_overdue counts from the due date. Only invoices with days_overdue strictly greater than min_days_overdue are included.',
        'Totals are calculated exactly in code: quote grand_total and total_overdue as returned, do not add them up yourself. top_overdue_customer is the customer with the highest total (ties: most days overdue).',
        'The response includes as_of (today for this data); use it to work out relative dates such as "tomorrow".',
        'Covers money owed on unpaid invoices ONLY: it has no sales, revenue, cost or profit figures and must never be presented as revenue or profit.',
      ].join(' '),
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ min_days_overdue }) =>
      runTool(GET_OVERDUE_INVOICES, async () => ({
        ...(await getOverdueReport(ctx.paths, ctx.asOfDate ?? todayIso(), min_days_overdue)),
      })),
  );
}
