/**
 * Reads a company's CSV records into plain objects, one per data row, keyed by header name.
 *
 * Row-level checks (types, dates, amounts) belong to each service's zod schema; this helper only
 * deals with the file itself: missing file, unreadable CSV, missing columns, rows with the wrong
 * number of fields. Error messages are owner-facing, so they name the kind of data
 * ("invoice data"), never a file path.
 */
import { readFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
import { DataError, NotFoundError } from '../lib/errors.js';
import { log } from '../lib/log.js';

export interface CsvRow {
  /** 1-based position among the data rows (the header doesn't count), for log messages. */
  row: number;
  values: Record<string, string>;
}

export interface CsvRead {
  rows: CsvRow[];
  /** Rows dropped because their number of fields didn't match the header. */
  badRows: number;
}

/**
 * @param path absolute path from CompanyPaths
 * @param label what the file holds, e.g. 'invoice data' (used in messages)
 * @param requiredColumns lower-case header names that must all be present
 */
export async function readCsvRows(
  path: string,
  label: string,
  requiredColumns: readonly string[],
): Promise<CsvRead> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new NotFoundError(`The ${label} was not found. Check the company's data folder.`);
    }
    throw error;
  }

  let records: string[][];
  try {
    records = parse(text, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      // A row with too few or too many fields is one bad row, not a broken file.
      relax_column_count: true,
    });
  } catch (error) {
    log.error(`Could not parse the ${label}`, {
      error: error instanceof Error ? error.message : String(error),
    });
    throw new DataError(`The ${label} could not be read because it is not valid CSV.`);
  }

  const [header, ...dataRows] = records;
  if (!header) throw new DataError(`The ${label} is empty.`);

  const columns = header.map((name) => name.toLowerCase());
  const missing = requiredColumns.filter((name) => !columns.includes(name));
  if (missing.length > 0) {
    throw new DataError(`The ${label} is missing these columns: ${missing.join(', ')}.`);
  }

  const rows: CsvRow[] = [];
  let badRows = 0;
  dataRows.forEach((fields, index) => {
    const row = index + 1;
    if (fields.length !== columns.length) {
      badRows += 1;
      log.warn(`Skipped a row in the ${label}: wrong number of fields`, {
        row,
        expected: columns.length,
        found: fields.length,
      });
      return;
    }
    const values: Record<string, string> = {};
    columns.forEach((name, column) => {
      values[name] = fields[column] ?? '';
    });
    rows.push({ row, values });
  });

  return { rows, badRows };
}
