/**
 * Errors with a message that is safe to show to the owner as-is.
 * Anything that is not an AppError is treated as unexpected and is never shown raw.
 */
export class AppError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** The input is wrong (bad date, unknown customer, text too long...). */
export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR');
  }
}

/** Something that should exist doesn't (company folder, customer, search index...). */
export class NotFoundError extends AppError {
  constructor(message: string) {
    super(message, 'NOT_FOUND');
  }
}

/** A data file exists but can't be read or is malformed. */
export class DataError extends AppError {
  constructor(message: string) {
    super(message, 'DATA_ERROR');
  }
}

/** The server's own settings are invalid; it refuses to start. */
export class ConfigError extends AppError {
  constructor(message: string) {
    super(message, 'CONFIG_ERROR');
  }
}
