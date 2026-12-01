import type { Response } from 'express';

/** A unique-constraint collision reported by any storage driver. */
export class UniqueViolationError extends Error {
  readonly field: string;

  constructor(field: string, message?: string) {
    super(message ?? `A record with the same ${field} already exists.`);
    this.name = 'UniqueViolationError';
    this.field = field;
  }
}

/** Thrown when a service reaches for the store before startup wired it up. */
export class StorageNotInitializedError extends Error {
  constructor() {
    super('Storage is not initialized. Call initStorage() before using the store.');
    this.name = 'StorageNotInitializedError';
  }
}

/** True for a driver-wrapped collision or a raw mongo duplicate-key error (11000). */
export function isUniqueViolation(error: unknown): boolean {
  if (error instanceof UniqueViolationError) {
    return true;
  }
  // Driver errors reach us as `unknown`; narrow before reading `code`.
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }
  return error.code === 11000;
}

/** Sends 409 for a unique-index collision. Returns true when it handled the error. */
export function respondDuplicateKey(res: Response, error: unknown): boolean {
  if (!isUniqueViolation(error)) {
    return false;
  }
  res.status(409).json({
    code: 'DUPLICATE',
    message: 'A record with the same unique key already exists.',
    error: 'DUPLICATE',
  });
  return true;
}
