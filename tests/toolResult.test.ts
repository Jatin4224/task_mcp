import { describe, expect, it, vi } from 'vitest';
import { NotFoundError, ValidationError } from '../src/lib/errors.js';
import { runTool, UNEXPECTED_ERROR_MESSAGE } from '../src/lib/toolResult.js';

// Keep test output clean; the logger writes to stderr.
vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

describe('runTool', () => {
  it('returns data as JSON text and structuredContent', async () => {
    const result = await runTool('demo', async () => ({ found: true, count: 2 }));
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({ found: true, count: 2 });
    expect(result.content).toEqual([
      { type: 'text', text: JSON.stringify({ found: true, count: 2 }, null, 2) },
    ]);
  });

  it.each([
    [new ValidationError('due_date must be in YYYY-MM-DD format.')],
    [new NotFoundError('Customer "Beta Bilders" not found. Did you mean: Beta Builders?')],
  ])('G5: passes an AppError message through, marked isError', async (error) => {
    const result = await runTool('demo', async () => {
      throw error;
    });
    expect(result).toEqual({ content: [{ type: 'text', text: error.message }], isError: true });
  });

  it('G5: hides unexpected errors (no stack traces or paths reach the client)', async () => {
    const result = await runTool('demo', async () => {
      throw new Error('ENOENT: no such file, open E:\\secret\\path.json');
    });
    expect(result).toEqual({
      content: [{ type: 'text', text: UNEXPECTED_ERROR_MESSAGE }],
      isError: true,
    });
    expect(JSON.stringify(result)).not.toMatch(/secret|ENOENT|at /);
  });
});
