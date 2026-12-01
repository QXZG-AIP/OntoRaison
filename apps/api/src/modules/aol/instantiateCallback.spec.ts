import type { Request, Response } from 'express';
import { instantiateCallbackHandler } from './instantiateCallback.js';

function mockRes() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
    send() {
      return this;
    },
  };
  return res as Response & { statusCode: number; body: unknown };
}

describe('instantiateCallbackHandler', () => {
  it('returns 204 for valid completion payload', () => {
    const res = mockRes();
    instantiateCallbackHandler(
      {
        body: {
          jobId: 'j1',
          status: 'succeeded',
          bindings: [{ kind: 'abox', status: 'succeeded', bindingId: 'b1' }],
        },
      } as Request,
      res,
    );
    expect(res.statusCode).toBe(204);
  });

  it('returns 400 for non-object body', () => {
    const res = mockRes();
    instantiateCallbackHandler({ body: 'nope' } as Request, res);
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ ok: false });
  });

  it('returns 400 for array body', () => {
    const res = mockRes();
    instantiateCallbackHandler({ body: [] } as Request, res);
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when jobId is missing', () => {
    const res = mockRes();
    instantiateCallbackHandler({ body: { status: 'succeeded' } } as Request, res);
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when status is invalid', () => {
    const res = mockRes();
    instantiateCallbackHandler({ body: { jobId: 'j1', status: 'queued' } } as Request, res);
    expect(res.statusCode).toBe(400);
  });
});
