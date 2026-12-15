import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_COMPANY_ID, loadConfig } from '../src/config.js';
import { ConfigError } from '../src/lib/errors.js';
import { PROJECT_ROOT } from '../src/lib/paths.js';

describe('loadConfig', () => {
  it('uses defaults when nothing is set', () => {
    const config = loadConfig({});
    expect(config).toEqual({
      companyId: DEFAULT_COMPANY_ID,
      dataDir: resolve(PROJECT_ROOT, 'data'),
      minRelevance: 0.35,
      asOfDate: undefined,
    });
  });

  it('treats blank values as unset', () => {
    const config = loadConfig({ COMPANY_ID: '  ', AS_OF_DATE: '', MIN_RELEVANCE: '' });
    expect(config.companyId).toBe(DEFAULT_COMPANY_ID);
    expect(config.asOfDate).toBeUndefined();
    expect(config.minRelevance).toBe(0.35);
  });

  it('resolves a relative DATA_DIR from the project folder, not the current directory', () => {
    expect(loadConfig({ DATA_DIR: './other-data' }).dataDir).toBe(
      resolve(PROJECT_ROOT, 'other-data'),
    );
  });

  it('keeps an absolute DATA_DIR as given', () => {
    const absolute = resolve(PROJECT_ROOT, '..', 'elsewhere');
    expect(loadConfig({ DATA_DIR: absolute }).dataDir).toBe(absolute);
  });

  it('reads valid values', () => {
    const config = loadConfig({
      COMPANY_ID: 'demo-company-b',
      MIN_RELEVANCE: '0.5',
      AS_OF_DATE: '2026-12-14',
    });
    expect(config.companyId).toBe('demo-company-b');
    expect(config.minRelevance).toBe(0.5);
    expect(config.asOfDate).toBe('2026-12-14');
  });

  it.each([['../../etc'], ['Sharma'], ['sharma building'], ['sharma/../x']])(
    'rejects COMPANY_ID %j (F1: no path tricks)',
    (companyId) => {
      expect(() => loadConfig({ COMPANY_ID: companyId })).toThrow(ConfigError);
    },
  );

  it.each([['1.5'], ['-0.1'], ['abc']])(
    'config error message: rejects MIN_RELEVANCE %j plainly',
    (value) => {
      expect(() => loadConfig({ MIN_RELEVANCE: value })).toThrow(ConfigError);
      expect(() => loadConfig({ MIN_RELEVANCE: value })).toThrow(
        'Invalid settings: MIN_RELEVANCE must be a number between 0 and 1',
      );
    },
  );

  it.each([['2026-02-30'], ['14-12-2026'], ['tomorrow']])('rejects AS_OF_DATE %j', (value) => {
    expect(() => loadConfig({ AS_OF_DATE: value })).toThrow(/AS_OF_DATE/);
  });

  it('reports every problem in one error', () => {
    expect(() => loadConfig({ COMPANY_ID: 'BAD', AS_OF_DATE: 'nope' })).toThrow(
      /COMPANY_ID.*AS_OF_DATE/,
    );
  });
});
