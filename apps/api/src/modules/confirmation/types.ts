export type ConfirmationErrorCode = 'NOT_FOUND' | 'INVALID_INPUT' | 'INTERNAL_ERROR';

export class ConfirmationError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: ConfirmationErrorCode,
  ) {
    super(message);
    this.name = 'ConfirmationError';
  }
}
