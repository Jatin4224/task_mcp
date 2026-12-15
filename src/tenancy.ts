import { stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { Config } from './config.js';
import { ConfigError, NotFoundError } from './lib/errors.js';

/**
 * Every file belonging to one company. All code gets its paths from here and never builds
 * them itself, so one company's data can't be read or written while serving another.
 */
export interface CompanyPaths {
  companyId: string;
  root: string;
  docsDir: string;
  customersCsv: string;
  invoicesCsv: string;
  followUpsFile: string;
  lanceDir: string;
  /** Used only when LanceDB can't load, or when FORCE_JSON_STORE=1. */
  jsonVectorFile: string;
}

export function companyPaths(config: Pick<Config, 'companyId' | 'dataDir'>): CompanyPaths {
  const root = resolve(config.dataDir, config.companyId);

  // COMPANY_ID is already restricted to [a-z0-9-]; this is a second check that the
  // resolved folder really is a direct child of the data folder.
  const fromDataDir = relative(config.dataDir, root);
  if (fromDataDir === '' || fromDataDir.startsWith('..') || isAbsolute(fromDataDir)) {
    throw new ConfigError(
      `COMPANY_ID "${config.companyId}" does not point inside the data folder.`,
    );
  }

  return {
    companyId: config.companyId,
    root,
    docsDir: join(root, 'docs'),
    customersCsv: join(root, 'customers.csv'),
    invoicesCsv: join(root, 'invoices.csv'),
    followUpsFile: join(root, 'followups.json'),
    lanceDir: join(root, '.lancedb'),
    jsonVectorFile: join(root, 'vectors.json'),
  };
}

/** Refuses to continue unless the company's folder exists. */
export async function assertCompanyExists(paths: CompanyPaths): Promise<void> {
  try {
    const info = await stat(paths.root);
    if (info.isDirectory()) return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  throw new NotFoundError(
    `No data folder for company "${paths.companyId}" at ${paths.root}. Check COMPANY_ID and DATA_DIR.`,
  );
}

/** 'sharma-building-supplies' → 'Sharma Building Supplies' (used in what the assistant says). */
export function companyDisplayName(companyId: string): string {
  return companyId
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
