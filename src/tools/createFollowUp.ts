import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { todayIso } from '../lib/dates.js';
import { runTool } from '../lib/toolResult.js';
import { createFollowUp, NOTE_MAX_LENGTH, NOTE_MIN_LENGTH } from '../services/followUps.js';
import type { ToolContext } from './context.js';

export const CREATE_FOLLOW_UP = 'create_follow_up';

const NOTE_MESSAGE = `note must be ${NOTE_MIN_LENGTH} to ${NOTE_MAX_LENGTH} characters.`;
const DATE_MESSAGE = 'due_date must be a date in YYYY-MM-DD format, e.g. 2026-12-15.';

/**
 * Inputs are exactly the brief's (customer, note, due_date) plus confirm and confirmation_token.
 * There is deliberately no assigned_to: the server takes it from customers.csv (Q31, E22).
 * The service re-checks everything (real calendar date, not in the past, known customer).
 */
const inputSchema = {
  customer: z
    .string({ error: 'customer is required and must be text.' })
    .trim()
    .min(1, 'customer is required.')
    .max(200, 'customer must be at most 200 characters.')
    .describe('Customer name as in the customer records, e.g. "Shree Ganesh Constructions".'),
  note: z
    .string({ error: 'note is required and must be text.' })
    .trim()
    .min(NOTE_MIN_LENGTH, NOTE_MESSAGE)
    .max(NOTE_MAX_LENGTH, NOTE_MESSAGE)
    .describe('What the salesperson should do, e.g. "Call about the overdue invoices".'),
  due_date: z
    .string({ error: DATE_MESSAGE })
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, DATE_MESSAGE)
    .describe(
      'YYYY-MM-DD. Today or later. Work out relative dates ("tomorrow") from the as_of date the tools return.',
    ),
  confirm: z
    .boolean({ error: 'confirm must be true or false.' })
    .optional()
    .describe(
      'Leave out for the preview. Set to true ONLY after the owner has explicitly agreed to the preview.',
    ),
  confirmation_token: z
    .string({ error: 'confirmation_token must be text.' })
    .trim()
    .max(200)
    .optional()
    .describe('The confirmation_token from the preview. Required when confirm is true.'),
};

const willSave = z.object({
  customer: z.string(),
  note: z.string(),
  due_date: z.string(),
  due_date_display: z.string(),
  assigned_to: z.string(),
});

const followUpRecord = z.object({
  id: z.string(),
  company_id: z.string(),
  customer: z.string(),
  assigned_to: z.string(),
  note: z.string(),
  due_date: z.string(),
  status: z.literal('open'),
  created_at: z.string(),
  confirmation_token: z.string(),
});

/** One object shape for the three outcomes; only the fields of the given status are present. */
const outputSchema = {
  status: z.enum(['preview', 'saved', 'already_saved']),
  company: z.string(),
  as_of: z.string(),
  will_save: willSave.optional(),
  confirmation_token: z.string().optional(),
  follow_up: followUpRecord.optional(),
  message: z.string(),
};

export function registerCreateFollowUp(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    CREATE_FOLLOW_UP,
    {
      title: 'Create a follow-up (preview, then confirm)',
      description: [
        `Create a follow-up to contact one of ${ctx.companyName}'s customers (any customer, overdue or not) by a due date. It is assigned automatically to that customer's salesperson.`,
        'Two steps: ALWAYS call first WITHOUT confirm to get a preview (nothing is saved). Show the preview to the owner, including the due date with its weekday and who it is assigned to, and ask for an explicit yes.',
        'Only after the owner agrees, call again with the customer, note and due_date exactly as in the preview (the note word for word) plus confirm: true and the returned confirmation_token. If the owner says no or wants changes, do not confirm; preview again with the new details instead.',
        'Confirming the same preview twice never creates a duplicate (status already_saved). due_date must be YYYY-MM-DD, today or later.',
      ].join(' '),
      inputSchema,
      outputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) =>
      runTool(CREATE_FOLLOW_UP, async () => ({
        ...(await createFollowUp(ctx.paths, ctx.asOfDate ?? todayIso(), args)),
      })),
  );
}
