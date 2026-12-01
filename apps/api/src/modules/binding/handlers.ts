import type { Request, RequestHandler, Response } from 'express';
import { OntologyDocumentError } from '../ontology/documentService.js';
import { respondDuplicateKey } from '../../storage/errors.js';
import {
  createBinding,
  deleteBinding,
  listBindings,
  updateBinding,
} from './service.js';
import type { AuthedRequest } from '../../auth.js';

export type BindingHandlers = {
  list: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
};

type BindingBody = { content?: string; expectedRevision?: number };

function actorId(req: AuthedRequest): string | undefined {
  const user = req.user as { id?: string } | undefined;
  return typeof user?.id === 'string' ? user.id : undefined;
}

function sendError(res: Response, error: unknown): void {
  if (error instanceof OntologyDocumentError) {
    res.status(error.status).json({ code: error.code, message: error.message, error: error.code });
    return;
  }
  if (respondDuplicateKey(res, error)) {
    return;
  }
  const message = error instanceof Error ? error.message : 'Unexpected binding error.';
  res.status(500).json({ code: 'WRITE_FAILED', message, error: 'WRITE_FAILED' });
}

function withErrors(handler: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req, res) => {
    handler(req, res).catch((error: unknown) => sendError(res, error));
  };
}

export function createBindingHandlers(): BindingHandlers {
  const list = withErrors(async (req, res) => {
    const bindings = await listBindings(String(req.params.id));
    res.status(200).json({ bindings });
  });

  const create = withErrors(async (req, res) => {
    const body = (req.body ?? {}) as BindingBody;
    const binding = await createBinding({
      ontologyId: String(req.params.id),
      content: String(body.content ?? ''),
      actorId: actorId(req),
    });
    res.status(201).json({ binding });
  });

  const update = withErrors(async (req, res) => {
    const body = (req.body ?? {}) as BindingBody;
    if (typeof body.content !== 'string' || typeof body.expectedRevision !== 'number') {
      throw new OntologyDocumentError(
        'content and expectedRevision are required.',
        400,
        'INVALID_INPUT',
      );
    }
    const binding = await updateBinding({
      ontologyId: String(req.params.id),
      bindingId: String(req.params.bindingId),
      content: body.content,
      expectedRevision: body.expectedRevision,
      actorId: actorId(req),
    });
    res.status(200).json({ binding });
  });

  const remove = withErrors(async (req, res) => {
    const result = await deleteBinding(String(req.params.id), String(req.params.bindingId));
    res.status(200).json(result);
  });

  return { list, create, update, remove };
}
