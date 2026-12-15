/**
 * Follow-ups behind `create_follow_up`: a two-step Preview → confirm flow.
 *
 * 1. Without `confirm`, validate and return a Preview plus a confirmation_token. Nothing touches
 *    the disk.
 * 2. With `confirm: true` and that token, validate again, check the token still matches the exact
 *    details, then append the record to followups.json (atomic write). The token is stored on the
 *    record, so confirming the same Preview twice returns the saved record instead of a duplicate.
 *
 * The token is a SHA-256 of {company, customer, note, due_date, assigned_to}: stateless, no
 * secret, no expiry (Q30). Every detail the Preview showed is in the hash, so if the customer's
 * salesperson changes in customers.csv between preview and confirm, the confirm is refused with
 * CONFIRM_MISMATCH_MESSAGE. A stale Preview is also caught because the due date is checked
 * against the As-of date again.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { formatDisplayDate, isValidIsoDate } from '../lib/dates.js';
import { DataError, ValidationError } from '../lib/errors.js';
import { log } from '../lib/log.js';
import type { CompanyPaths } from '../tenancy.js';
import { findCustomer, loadCustomers } from './customers.js';

/**
 * Why a confirm was refused. The token is a stateless hash (Q30), so the server can't tell which
 * detail differs; the message says what must match instead (Q62).
 */
export const CONFIRM_MISMATCH_MESSAGE =
  'Nothing was saved: these details do not match the preview, or the preview is out of date. The customer, note and due date must be exactly as in the preview (the note word for word), with its confirmation_token. Please preview again with the details you want to save.';

export interface FollowUpRequest {
  customer: string;
  note: string;
  due_date: string;
  confirm?: boolean;
  confirmation_token?: string;
}

/** One saved Follow-up, as stored in followups.json. */
export interface FollowUpRecord {
  id: string;
  company_id: string;
  customer: string;
  assigned_to: string;
  note: string;
  due_date: string;
  status: 'open';
  created_at: string;
  confirmation_token: string;
}

export interface FollowUpPreview {
  status: 'preview';
  company: string;
  as_of: string;
  will_save: {
    customer: string;
    note: string;
    due_date: string;
    due_date_display: string;
    assigned_to: string;
  };
  confirmation_token: string;
  message: string;
}

export interface FollowUpSaved {
  status: 'saved' | 'already_saved';
  company: string;
  as_of: string;
  follow_up: FollowUpRecord;
  message: string;
}

/** Shape check for a stored record before it is returned to the owner as "already saved". */
const followUpRecordSchema = z.object({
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

export const NOTE_MIN_LENGTH = 3;
export const NOTE_MAX_LENGTH = 500;

export const PREVIEW_MESSAGE =
  'Nothing has been saved yet. Show this preview to the owner and ask for an explicit yes; then call again with confirm: true and this confirmation_token.';

/** SHA-256 (hex) of the exact details a Preview showed, assignee included. Key order is fixed. */
export function confirmationToken(fields: {
  company: string;
  customer: string;
  note: string;
  due_date: string;
  assigned_to: string;
}): string {
  const normalised = JSON.stringify({
    company: fields.company,
    customer: fields.customer,
    note: fields.note,
    due_date: fields.due_date,
    assigned_to: fields.assigned_to,
  });
  return createHash('sha256').update(normalised, 'utf8').digest('hex');
}

function validateNote(note: unknown): string {
  if (typeof note !== 'string') throw new ValidationError('note must be text.');
  const trimmed = note.trim();
  if (trimmed.length < NOTE_MIN_LENGTH || trimmed.length > NOTE_MAX_LENGTH) {
    throw new ValidationError(
      `note must be ${NOTE_MIN_LENGTH} to ${NOTE_MAX_LENGTH} characters long (it is ${trimmed.length}).`,
    );
  }
  return trimmed;
}

/** Format and calendar checks only; the not-in-the-past check is separate (see confirm). */
function validateDueDate(dueDate: unknown): string {
  if (typeof dueDate !== 'string') throw new ValidationError('due_date must be text.');
  const trimmed = dueDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new ValidationError(
      `due_date must use the YYYY-MM-DD format, e.g. 2026-12-15 (got "${trimmed}").`,
    );
  }
  if (!isValidIsoDate(trimmed)) {
    throw new ValidationError(`due_date ${trimmed} is not a real calendar date.`);
  }
  return trimmed;
}

function assertNotPast(dueDate: string, asOf: string): void {
  if (dueDate < asOf) {
    throw new ValidationError(
      `due_date ${dueDate} is in the past (today is ${asOf}). Choose today or a later date.`,
    );
  }
}

/**
 * Preview (confirm not true) or save (confirm: true + confirmation_token) a Follow-up.
 * `asOf` is "today"; `now` only stamps created_at.
 */
export async function createFollowUp(
  paths: CompanyPaths,
  asOf: string,
  request: FollowUpRequest,
  now: Date = new Date(),
): Promise<FollowUpPreview | FollowUpSaved> {
  if (!isValidIsoDate(asOf)) {
    throw new ValidationError(`The As-of date "${asOf}" is not a real date in YYYY-MM-DD format.`);
  }
  const confirming = request.confirm === true;
  const suppliedToken =
    typeof request.confirmation_token === 'string' ? request.confirmation_token.trim() : '';
  if (confirming && suppliedToken === '') {
    throw new ValidationError(
      'Preview first: call create_follow_up without confirm to get a preview and a confirmation_token, show the preview to the owner, and confirm only after an explicit yes.',
    );
  }

  const note = validateNote(request.note);
  const dueDate = validateDueDate(request.due_date);
  if (typeof request.customer !== 'string') throw new ValidationError('customer must be text.');
  const { customers } = await loadCustomers(paths);
  const customer = findCustomer(customers, request.customer);

  const company = paths.companyId;
  const token = confirmationToken({
    company,
    customer: customer.name,
    note,
    due_date: dueDate,
    assigned_to: customer.salesperson,
  });
  const dueDateDisplay = formatDisplayDate(dueDate);

  if (!confirming) {
    assertNotPast(dueDate, asOf);
    return {
      status: 'preview',
      company,
      as_of: asOf,
      will_save: {
        customer: customer.name,
        note,
        due_date: dueDate,
        due_date_display: dueDateDisplay,
        assigned_to: customer.salesperson,
      },
      confirmation_token: token,
      message: PREVIEW_MESSAGE,
    };
  }

  if (suppliedToken !== token) {
    throw new ValidationError(CONFIRM_MISMATCH_MESSAGE);
  }

  return withFileLock(paths.followUpsFile, async () => {
    const records = await readRawFollowUps(paths);
    const existing = records.find(
      (record) =>
        typeof record === 'object' &&
        record !== null &&
        (record as { confirmation_token?: unknown }).confirmation_token === token,
    );
    if (existing) {
      const checked = followUpRecordSchema.safeParse(existing);
      if (!checked.success) {
        log.error('A saved follow-up matching this token is malformed; refusing to return it', {
          issues: checked.error.issues.map((issue) => issue.path.join('.')),
        });
        throw new DataError(
          'The saved follow-ups file has a damaged record, so nothing was saved. Fix or move that file, then try again.',
        );
      }
      return {
        status: 'already_saved',
        company,
        as_of: asOf,
        follow_up: checked.data,
        message: 'This follow-up was already saved from this preview; nothing new was added.',
      };
    }

    // Re-checked against today's As-of date, so a preview from an earlier day can't save a
    // due date that has since passed.
    assertNotPast(dueDate, asOf);

    const record: FollowUpRecord = {
      id: randomUUID(),
      company_id: company,
      customer: customer.name,
      assigned_to: customer.salesperson,
      note,
      due_date: dueDate,
      status: 'open',
      created_at: now.toISOString(),
      confirmation_token: token,
    };
    await writeAtomically(paths.followUpsFile, [...records, record]);
    log.info('Follow-up saved', { id: record.id, customer: record.customer });
    return {
      status: 'saved',
      company,
      as_of: asOf,
      follow_up: record,
      message: `Saved: follow-up for ${record.customer} due ${dueDateDisplay}, assigned to ${record.assigned_to}.`,
    };
  });
}

/** Every saved Follow-up for the company (an empty list if none has been saved yet). */
export async function readFollowUps(paths: CompanyPaths): Promise<FollowUpRecord[]> {
  return (await readRawFollowUps(paths)) as FollowUpRecord[];
}

/** Records exactly as stored, so that rewriting the file never alters older entries. */
async function readRawFollowUps(paths: CompanyPaths): Promise<unknown[]> {
  let text: string;
  try {
    text = await readFile(paths.followUpsFile, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }

  let parsed: unknown;
  try {
    // Editors such as Notepad may save UTF-8 with a byte-order mark, which JSON.parse rejects.
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    parsed = undefined;
  }
  if (!Array.isArray(parsed)) {
    log.error('The follow-ups file is not a valid JSON list; refusing to overwrite it');
    throw new DataError(
      'The saved follow-ups file is damaged, so nothing was saved. Fix or move that file, then try again.',
    );
  }
  return parsed;
}

const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_ATTEMPTS = 5;

/**
 * Writes a temporary file next to the target, then renames it over the target, so a crash
 * leaves either the old file or the new one, never half of one. On Windows the rename can fail
 * briefly while another program (an editor, antivirus) has the file open, so it is retried.
 */
async function writeAtomically(file: string, records: unknown[]): Promise<void> {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(records, null, 2)}\n`, 'utf8');
    for (let attempt = 1; ; attempt += 1) {
      try {
        await rename(temp, file);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? '';
        if (!RENAME_RETRY_CODES.has(code) || attempt >= RENAME_ATTEMPTS) throw error;
        await sleep(50 * attempt);
      }
    }
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    log.error('Could not write the follow-ups file', {
      error: error instanceof Error ? error.message : String(error),
    });
    throw new DataError(
      'The follow-up could not be saved because the follow-ups file could not be written. Nothing was saved; please try again.',
    );
  }
}

/**
 * One queue per file: saves in this process run one at a time, so none is lost.
 * The lock is in-process only: two server processes pointed at the same data folder could still
 * race and one save could overwrite the other. That is acceptable for a single-owner local server
 * (Claude Desktop starts one process); a shared deployment would need a file lock or a database.
 */
const queues = new Map<string, Promise<void>>();

async function withFileLock<T>(file: string, work: () => Promise<T>): Promise<T> {
  const previous = queues.get(file) ?? Promise.resolve();
  const run = previous.then(work);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  queues.set(file, settled);
  try {
    return await run;
  } finally {
    if (queues.get(file) === settled) queues.delete(file);
  }
}
