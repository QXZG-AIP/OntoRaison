import type { Response } from 'express';
import { respondDuplicateKey, UniqueViolationError } from './errors.js';

describe('respondDuplicateKey', () => {
  it('maps UniqueViolationError to the 409 DUPLICATE body', () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    const handled = respondDuplicateKey(
      res as unknown as Response,
      new UniqueViolationError('slug'),
    );

    expect(handled).toBe(true);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      code: 'DUPLICATE',
      message: 'A record with the same unique key already exists.',
      error: 'DUPLICATE',
    });
  });

  it('still maps a raw mongo 11000 to 409', () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    const handled = respondDuplicateKey(res as unknown as Response, { code: 11000 });

    expect(handled).toBe(true);
    expect(res.status).toHaveBeenCalledWith(409);
  });

  it('passes through unrelated errors', () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    const handled = respondDuplicateKey(res as unknown as Response, new Error('boom'));

    expect(handled).toBe(false);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });
});
