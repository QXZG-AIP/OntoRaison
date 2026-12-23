import type { Request, RequestHandler, Response } from 'express';
import { OntologyDocumentError } from '../ontology/documentService.js';
import { respondDuplicateKey } from '../../storage/errors.js';
import {
  createBinding,
  deleteBinding,
  listBindings,
  updateBinding,
} from './service.js';
import { DatasourceError } from '../datasource/types.js';
import { draftBindingFromDatasource } from './fromDatasource.js';
import type { AuthedRequest } from '../../auth.js';

export type BindingHandlers = {
  list: RequestHandler;
  create: RequestHandler;
  fromDatasource: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
};

type BindingBody = { content?: string; expectedRevision?: number };

function actorId(req: AuthedRequest): string | undefined {
  const user = req.user as { id?: string } | undefined;
  return typeof user?.id === 'string' ? user.id : undefined;
}

function sendError(res: Response, error: unknown): void {
  if (error instanceof OntologyDocumentError || error instanceof DatasourceError) {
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

  const fromDatasource = withErrors(async (req, res) => {
    const { datasource, content } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof datasource !== 'string' || !datasource.trim() ||
      (content !== undefined && (typeof content !== 'string' || !content.trim()))) {
      throw new OntologyDocumentError('datasource is required and content must be non-empty text.', 400, 'INVALID_INPUT');
    }
    const draft = await draftBindingFromDatasource(String(req.params.id), datasource.trim(), content);
    res.status(200).json(draft);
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

  return { list, create, fromDatasource, update, remove };
}
