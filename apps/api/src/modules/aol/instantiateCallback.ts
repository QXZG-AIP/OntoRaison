import type { Request, Response } from 'express';

/** Hub parent-job completion webhook (v1: no auth). */
export function instantiateCallbackHandler(req: Request, res: Response): void {
  const body = req.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    res.status(400).json({ ok: false, error: 'expected JSON object body' });
    return;
  }
  const jobId = (body as { jobId?: unknown }).jobId;
  const status = (body as { status?: unknown }).status;
  if (typeof jobId !== 'string' || !jobId.trim()) {
    res.status(400).json({ ok: false, error: 'jobId is required' });
    return;
  }
  if (status !== 'succeeded' && status !== 'failed') {
    res.status(400).json({ ok: false, error: 'status must be succeeded or failed' });
    return;
  }
  // v1: structured audit log; persistence/UI deferred.
  console.info(
    JSON.stringify({
      event: 'aol_instantiate_callback',
      jobId,
      status,
      source: (body as { source?: unknown }).source,
      ontologyId: (body as { ontologyId?: unknown }).ontologyId,
      bindings: (body as { bindings?: unknown }).bindings,
    }),
  );
  res.status(204).send();
}
