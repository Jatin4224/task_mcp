/**
 * create_follow_up at the service level (TEST_CASES §E). Today = 2026-12-14 (Mon).
 * Every test gets its own copy of the fixture company in a temp folder, because confirms write.
 */
import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataError, NotFoundError, ValidationError } from '../src/lib/errors.js';
import { PROJECT_ROOT } from '../src/lib/paths.js';
import {
  CONFIRM_MISMATCH_MESSAGE,
  confirmationToken,
  createFollowUp,
  type FollowUpPreview,
  type FollowUpRequest,
  type FollowUpSaved,
  PREVIEW_MESSAGE,
  readFollowUps,
} from '../src/services/followUps.js';
import { type CompanyPaths, companyPaths } from '../src/tenancy.js';

const AS_OF = '2026-12-14';
const fixturePaths = companyPaths({
  companyId: 'test-co',
  dataDir: join(PROJECT_ROOT, 'tests', 'fixtures', 'records'),
});

const E1: FollowUpRequest = {
  customer: 'Beta Builders',
  note: 'Call about ₹25,000 overdue',
  due_date: '2026-12-15',
};

let dataDir: string;
let paths: CompanyPaths;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'mini-ai-brain-followups-'));
  paths = companyPaths({ companyId: 'test-co', dataDir });
  await mkdir(paths.root);
  await copyFile(fixturePaths.customersCsv, paths.customersCsv);
  await copyFile(fixturePaths.invoicesCsv, paths.invoicesCsv);
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

async function preview(request: FollowUpRequest = E1, asOf = AS_OF): Promise<FollowUpPreview> {
  const result = await createFollowUp(paths, asOf, request);
  expect(result.status).toBe('preview');
  return result as FollowUpPreview;
}

async function confirm(
  request: FollowUpRequest,
  token: string,
  asOf = AS_OF,
): Promise<FollowUpSaved> {
  return (await createFollowUp(paths, asOf, {
    ...request,
    confirm: true,
    confirmation_token: token,
  })) as FollowUpSaved;
}

describe('preview', () => {
  it('E1: returns a preview with weekday date and assigned_to; nothing is written', async () => {
    const result = await preview();
    expect(result).toEqual({
      status: 'preview',
      company: 'test-co',
      as_of: AS_OF,
      will_save: {
        customer: 'Beta Builders',
        note: 'Call about ₹25,000 overdue',
        due_date: '2026-12-15',
        due_date_display: 'Tue 15 Dec 2026',
        assigned_to: 'Neha',
      },
      confirmation_token: confirmationToken({
        company: 'test-co',
        customer: 'Beta Builders',
        note: 'Call about ₹25,000 overdue',
        due_date: '2026-12-15',
        assigned_to: 'Neha',
      }),
      message: PREVIEW_MESSAGE,
    });
    expect(result.confirmation_token).toMatch(/^[0-9a-f]{64}$/);
    expect(await exists(paths.followUpsFile)).toBe(false);
  });

  it('E1: an existing followups.json is left byte-for-byte unchanged', async () => {
    const saved = await confirm(E1, (await preview()).confirmation_token);
    expect(saved.status).toBe('saved');
    const before = await readFile(paths.followUpsFile, 'utf8');
    await preview({ ...E1, note: 'Another call' });
    expect(await readFile(paths.followUpsFile, 'utf8')).toBe(before);
  });

  it('E6: the same follow-up regardless of name case and spacing', async () => {
    const a = await preview();
    const b = await preview({ ...E1, customer: '  beta  builders ', note: `  ${E1.note}  ` });
    expect(b.will_save.customer).toBe('Beta Builders');
    expect(b.will_save.note).toBe(E1.note);
    expect(b.confirmation_token).toBe(a.confirmation_token);
  });

  it('E22: assigned_to comes from customers.csv, never from the input', async () => {
    const sneaky = { ...E1, assigned_to: 'Mallory' } as FollowUpRequest;
    const result = await preview(sneaky);
    expect(result.will_save.assigned_to).toBe('Neha');
    const saved = await confirm(sneaky, result.confirmation_token);
    expect(saved.follow_up.assigned_to).toBe('Neha');
  });

  it('E21: a customer with no invoices (Delta Tiles) can get a follow-up, assigned to Amit', async () => {
    const result = await preview({ ...E1, customer: 'Delta Tiles' });
    expect(result.will_save.assigned_to).toBe('Amit');
    const saved = await confirm({ ...E1, customer: 'Delta Tiles' }, result.confirmation_token);
    expect(saved.status).toBe('saved');
    expect(saved.follow_up.assigned_to).toBe('Amit');
  });
});

describe('confirm', () => {
  it('E2: saves a full record and the file gains one record', async () => {
    const { confirmation_token } = await preview();
    const now = new Date('2026-12-14T10:30:00.000Z');
    const result = (await createFollowUp(
      paths,
      AS_OF,
      { ...E1, confirm: true, confirmation_token },
      now,
    )) as FollowUpSaved;

    expect(result.status).toBe('saved');
    expect(result.follow_up).toEqual({
      id: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
      company_id: 'test-co',
      customer: 'Beta Builders',
      assigned_to: 'Neha',
      note: 'Call about ₹25,000 overdue',
      due_date: '2026-12-15',
      status: 'open',
      created_at: '2026-12-14T10:30:00.000Z',
      confirmation_token,
    });
    expect(result.message).toBe(
      'Saved: follow-up for Beta Builders due Tue 15 Dec 2026, assigned to Neha.',
    );
    expect(await readFollowUps(paths)).toEqual([result.follow_up]);
    // No temp files left behind by the atomic write.
    expect(await readdir(paths.root)).toEqual(
      expect.not.arrayContaining([expect.stringMatching(/\.tmp$/)]),
    );
  });

  it('E3: confirm without a token → "Preview first"; nothing saved', async () => {
    await expect(createFollowUp(paths, AS_OF, { ...E1, confirm: true })).rejects.toThrow(
      /^Preview first/,
    );
    await expect(
      createFollowUp(paths, AS_OF, { ...E1, confirm: true, confirmation_token: '  ' }),
    ).rejects.toThrow(ValidationError);
    expect(await exists(paths.followUpsFile)).toBe(false);
  });

  it('E4: a made-up token is refused; nothing saved', async () => {
    await expect(confirm(E1, 'abc')).rejects.toThrow(new ValidationError(CONFIRM_MISMATCH_MESSAGE));
    expect(await exists(paths.followUpsFile)).toBe(false);
  });

  it('E5: preview note A, confirm note B with token A → refused; nothing saved', async () => {
    const { confirmation_token } = await preview();
    await expect(
      confirm({ ...E1, note: 'Call about something else' }, confirmation_token),
    ).rejects.toThrow(new ValidationError(CONFIRM_MISMATCH_MESSAGE));
    await expect(confirm({ ...E1, due_date: '2026-12-16' }, confirmation_token)).rejects.toThrow(
      ValidationError,
    );
    await expect(confirm({ ...E1, customer: 'Alpha Traders' }, confirmation_token)).rejects.toThrow(
      ValidationError,
    );
    expect(await exists(paths.followUpsFile)).toBe(false);
  });

  it('E5: a slightly reworded note is refused; the message says what must match', async () => {
    const { confirmation_token } = await preview();
    await expect(
      confirm({ ...E1, note: 'Call about ₹25,000 overdue.' }, confirmation_token),
    ).rejects.toThrow(new ValidationError(CONFIRM_MISMATCH_MESSAGE));
    expect(await exists(paths.followUpsFile)).toBe(false);
  });

  it('E4/E5: the refusal is plain and says the details must be exactly as previewed', () => {
    expect(CONFIRM_MISMATCH_MESSAGE).toMatch(/^Nothing was saved/);
    expect(CONFIRM_MISMATCH_MESSAGE).toContain(
      'The customer, note and due date must be exactly as in the preview (the note word for word)',
    );
    expect(CONFIRM_MISMATCH_MESSAGE).toContain(
      'Please preview again with the details you want to save.',
    );
  });

  it('a token from another company does not match', async () => {
    const otherCompanyToken = confirmationToken({
      company: 'other-co',
      customer: 'Beta Builders',
      note: E1.note,
      due_date: E1.due_date,
      assigned_to: 'Neha',
    });
    await expect(confirm(E1, otherCompanyToken)).rejects.toThrow(ValidationError);
  });

  it('token covers the assignee: a salesperson change between preview and confirm is refused', async () => {
    const { confirmation_token, will_save } = await preview();
    expect(will_save.assigned_to).toBe('Neha');
    const csv = await readFile(paths.customersCsv, 'utf8');
    const changed = csv.replace(
      'Beta Builders,Delhi,500000,Neha,45',
      'Beta Builders,Delhi,500000,Ravi,45',
    );
    expect(changed).not.toBe(csv);
    await writeFile(paths.customersCsv, changed);

    await expect(confirm(E1, confirmation_token)).rejects.toThrow(
      new ValidationError(CONFIRM_MISMATCH_MESSAGE),
    );
    expect(await exists(paths.followUpsFile)).toBe(false);
    // A fresh preview shows the new salesperson and can be confirmed.
    const again = await preview();
    expect(again.will_save.assigned_to).toBe('Ravi');
    expect((await confirm(E1, again.confirmation_token)).follow_up.assigned_to).toBe('Ravi');
  });

  it('E19: confirming the same preview twice returns the same record; no duplicate', async () => {
    const { confirmation_token } = await preview();
    const first = await confirm(E1, confirmation_token);
    const second = await confirm(E1, confirmation_token);
    expect(second.status).toBe('already_saved');
    expect(second.follow_up.id).toBe(first.follow_up.id);
    expect(second.follow_up).toEqual(first.follow_up);
    expect(await readFollowUps(paths)).toHaveLength(1);
  });

  it('E20: a stale preview whose due date is now past is refused; nothing saved', async () => {
    const { confirmation_token } = await preview(); // previewed on 2026-12-14 for 2026-12-15
    await expect(confirm(E1, confirmation_token, '2026-12-16')).rejects.toThrow(
      /due_date 2026-12-15 is in the past \(today is 2026-12-16\)/,
    );
    expect(await exists(paths.followUpsFile)).toBe(false);
  });

  it('a stale preview whose due date is still today or later can be confirmed', async () => {
    const { confirmation_token } = await preview();
    expect((await confirm(E1, confirmation_token, '2026-12-15')).status).toBe('saved');
  });

  it('E15: two confirmed follow-ups in a row are both kept', async () => {
    const a = await preview();
    const b = await preview({ ...E1, customer: 'Alpha Traders', note: 'Ask about INV-T2' });
    await confirm(E1, a.confirmation_token);
    await confirm(
      { ...E1, customer: 'Alpha Traders', note: 'Ask about INV-T2' },
      b.confirmation_token,
    );
    expect((await readFollowUps(paths)).map((r) => r.customer)).toEqual([
      'Beta Builders',
      'Alpha Traders',
    ]);
  });

  it('E15: simultaneous confirms are serialised and none is lost', async () => {
    const requests = Array.from({ length: 8 }, (_, i) => ({ ...E1, note: `Call number ${i}` }));
    const previews = await Promise.all(requests.map((r) => preview(r)));
    const results = await Promise.all(
      requests.map((r, i) => confirm(r, previews[i]?.confirmation_token ?? '')),
    );
    expect(results.every((r) => r.status === 'saved')).toBe(true);
    const saved = await readFollowUps(paths);
    expect(saved.map((r) => r.note).sort()).toEqual(requests.map((r) => r.note).sort());
  });

  it('E15: the same token confirmed simultaneously saves exactly once', async () => {
    const { confirmation_token } = await preview();
    const results = await Promise.all([
      confirm(E1, confirmation_token),
      confirm(E1, confirmation_token),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['already_saved', 'saved']);
    expect(await readFollowUps(paths)).toHaveLength(1);
  });

  it('E16: followups.json is created on the first save', async () => {
    expect(await exists(paths.followUpsFile)).toBe(false);
    await confirm(E1, (await preview()).confirmation_token);
    expect(await exists(paths.followUpsFile)).toBe(true);
    expect(JSON.parse(await readFile(paths.followUpsFile, 'utf8'))).toHaveLength(1);
  });

  it('E17: a note with quotes and emoji round-trips exactly as valid JSON', async () => {
    const request = { ...E1, note: 'He said "pay Friday" 🙏 \\ done' };
    const saved = await confirm(request, (await preview(request)).confirmation_token);
    expect(saved.follow_up.note).toBe('He said "pay Friday" 🙏 \\ done');
    const fromDisk = JSON.parse(await readFile(paths.followUpsFile, 'utf8'));
    expect(fromDisk[0].note).toBe('He said "pay Friday" 🙏 \\ done');
  });

  it('keeps older records exactly as they were when appending', async () => {
    const older = [{ id: 'legacy-1', note: 'kept as is', extra_field: 42 }];
    await writeFile(paths.followUpsFile, JSON.stringify(older));
    await confirm(E1, (await preview()).confirmation_token);
    const all = JSON.parse(await readFile(paths.followUpsFile, 'utf8'));
    expect(all[0]).toEqual(older[0]);
    expect(all).toHaveLength(2);
  });

  it('a damaged followups.json is refused and never overwritten', async () => {
    await writeFile(paths.followUpsFile, '{ not json');
    const { confirmation_token } = await preview();
    await expect(confirm(E1, confirmation_token)).rejects.toThrow(DataError);
    expect(await readFile(paths.followUpsFile, 'utf8')).toBe('{ not json');

    await writeFile(paths.followUpsFile, '{"an":"object"}');
    await expect(confirm(E1, confirmation_token)).rejects.toThrow(DataError);
    expect(await readFile(paths.followUpsFile, 'utf8')).toBe('{"an":"object"}');
  });

  it('BOM in followups.json: a file saved with a UTF-8 byte-order mark is still read', async () => {
    const older = [{ id: 'legacy-1', note: 'saved by Notepad' }];
    await writeFile(paths.followUpsFile, `\uFEFF${JSON.stringify(older)}`, 'utf8');
    expect(await readFollowUps(paths)).toEqual(older);
    const saved = await confirm(E1, (await preview()).confirmation_token);
    expect(saved.status).toBe('saved');
    const all = JSON.parse(await readFile(paths.followUpsFile, 'utf8'));
    expect(all).toEqual([older[0], saved.follow_up]);
  });

  it('malformed matched record: a damaged record with this token is refused, not returned', async () => {
    const { confirmation_token } = await preview();
    const damaged = [{ id: 7, confirmation_token, note: null }];
    const text = JSON.stringify(damaged);
    await writeFile(paths.followUpsFile, text);
    await expect(confirm(E1, confirmation_token)).rejects.toThrow(
      new DataError(
        'The saved follow-ups file has a damaged record, so nothing was saved. Fix or move that file, then try again.',
      ),
    );
    expect(await readFile(paths.followUpsFile, 'utf8')).toBe(text);
  });
});

describe('validation (preview and confirm)', () => {
  it('E7: a misspelt customer suggests the closest name', async () => {
    await expect(preview({ ...E1, customer: 'Beta Bilders' })).rejects.toThrow(
      new NotFoundError('Customer "Beta Bilders" not found. Did you mean: Beta Builders?'),
    );
  });

  it('E8: an unknown customer lists the known ones', async () => {
    await expect(preview({ ...E1, customer: 'Unknown Pvt Ltd' })).rejects.toThrow(
      /not found\. Known customers: Alpha Traders, Beta Builders/,
    );
  });

  it('E9: a due date in the past is refused', async () => {
    await expect(preview({ ...E1, due_date: '2026-12-13' })).rejects.toThrow(
      new ValidationError(
        'due_date 2026-12-13 is in the past (today is 2026-12-14). Choose today or a later date.',
      ),
    );
  });

  it('E10: a date that does not exist is refused', async () => {
    await expect(preview({ ...E1, due_date: '2026-02-30' })).rejects.toThrow(
      /not a real calendar date/,
    );
  });

  it.each([['15/12/2026'], ['tomorrow'], ['2026-12-5'], ['']])(
    'E11: due_date %j must use YYYY-MM-DD',
    async (due_date) => {
      await expect(preview({ ...E1, due_date })).rejects.toThrow(/YYYY-MM-DD/);
    },
  );

  it.each([[''], ['ok'], ['   ok   ']])('E12: note %j is too short', async (note) => {
    await expect(preview({ ...E1, note })).rejects.toThrow(/3 to 500 characters/);
  });

  it('E13: a 501-character note is too long; 500 is fine', async () => {
    await expect(preview({ ...E1, note: 'x'.repeat(501) })).rejects.toThrow(
      /3 to 500 characters long \(it is 501\)/,
    );
    expect((await preview({ ...E1, note: 'x'.repeat(500) })).will_save.note).toHaveLength(500);
  });

  it('E14: today is allowed as a due date', async () => {
    const result = await preview({ ...E1, due_date: AS_OF });
    expect(result.will_save.due_date_display).toBe('Mon 14 Dec 2026');
    const saved = await confirm({ ...E1, due_date: AS_OF }, result.confirmation_token);
    expect(saved.status).toBe('saved');
  });

  it('confirm re-validates too: a bad note with confirm is refused before any write', async () => {
    await expect(confirm({ ...E1, note: 'ok' }, 'abc')).rejects.toThrow(/3 to 500 characters/);
    expect(await exists(paths.followUpsFile)).toBe(false);
  });

  it('refuses non-text input when called without MCP validation', async () => {
    const bad = { ...E1, note: 42 } as unknown as FollowUpRequest;
    await expect(preview(bad)).rejects.toThrow(ValidationError);
  });

  it('a missing customers.csv gives a plain not-found error', async () => {
    await rm(paths.customersCsv);
    await expect(preview()).rejects.toThrow(/customer data was not found/);
  });
});
