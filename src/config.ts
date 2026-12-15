import { isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import { isValidIsoDate } from './lib/dates.js';
import { ConfigError } from './lib/errors.js';
import { PROJECT_ROOT } from './lib/paths.js';

export const DEFAULT_COMPANY_ID = 'sharma-building-supplies';
export const COMPANY_ID_PATTERN = /^[a-z0-9-]+$/;

export interface Config {
  /** Which company folder under dataDir to serve. */
  companyId: string;
  /** Absolute path of the folder holding one sub-folder per company. */
  dataDir: string;
  /** Minimum similarity (0..1) for a passage to count as relevant. */
  minRelevance: number;
  /** Fixed "today" (YYYY-MM-DD) for overdue maths; undefined means the real date. */
  asOfDate?: string;
}

const MIN_RELEVANCE_MESSAGE = 'must be a number between 0 and 1';

const envSchema = z.object({
  COMPANY_ID: z
    .string()
    .trim()
    .regex(COMPANY_ID_PATTERN, 'may only contain lowercase letters, digits and hyphens')
    .default(DEFAULT_COMPANY_ID),
  DATA_DIR: z.string().trim().default('./data'),
  MIN_RELEVANCE: z.coerce
    .number({ error: MIN_RELEVANCE_MESSAGE })
    .min(0, MIN_RELEVANCE_MESSAGE)
    .max(1, MIN_RELEVANCE_MESSAGE)
    .default(0.35),
  AS_OF_DATE: z
    .string()
    .trim()
    .refine(isValidIsoDate, 'must be a real date in YYYY-MM-DD format')
    .optional(),
});

const KEYS = ['COMPANY_ID', 'DATA_DIR', 'MIN_RELEVANCE', 'AS_OF_DATE'] as const;

/**
 * Reads and validates settings. A blank value (e.g. `AS_OF_DATE=` in .env) counts as unset,
 * so the default applies. Throws ConfigError listing every problem at once.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const raw: Record<string, string | undefined> = {};
  for (const key of KEYS) {
    const value = env[key];
    raw[key] = value === undefined || value.trim() === '' ? undefined : value;
  }

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.')} ${issue.message}`)
      .join('; ');
    throw new ConfigError(`Invalid settings: ${problems}`);
  }

  const { COMPANY_ID, DATA_DIR, MIN_RELEVANCE, AS_OF_DATE } = parsed.data;
  return {
    companyId: COMPANY_ID,
    dataDir: isAbsolute(DATA_DIR) ? DATA_DIR : resolve(PROJECT_ROOT, DATA_DIR),
    minRelevance: MIN_RELEVANCE,
    asOfDate: AS_OF_DATE,
  };
}

/** Loads <project>/.env if it exists. A missing .env is fine: every setting has a default. */
export function loadDotEnv(): void {
  try {
    process.loadEnvFile(resolve(PROJECT_ROOT, '.env'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
