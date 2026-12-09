import type { RequestHandler } from 'express';
import { ONTOLOGY_VERSION_SOURCES, type OntologyVersionSource } from '@ontology/shared';
import {
  applyOntologyVersion,
  createOntologyDocument,
  deleteOntologyDocument,
  getOntologyDocument,
  getOntologyRevision,
  listOntologyDocuments,
  OntologyDocumentError,
  saveOntologyWithBinding,
  updateOntologyDocument,
} from './documentService.js';
import { getOntologyVersion, listOntologyVersions } from './versionService.js';
import { respondDuplicateKey } from '../../storage/errors.js';
import type { AuthedRequest } from '../../auth.js';

export type OntologyDocumentHandlers = {
  list: RequestHandler;
  getOne: RequestHandler;
  getRevision: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  publish: RequestHandler;
  saveDraft: RequestHandler;
  apply: RequestHandler;
  remove: RequestHandler;
  listVersions: RequestHandler;
  getVersion: RequestHandler;
};

function actorId(req: AuthedRequest): string | undefined {
  const user = req.user as { id?: string } | undefined;
  return typeof user?.id === 'string' ? user.id : undefined;
}

function sendError(res: Parameters<RequestHandler>[1], error: unknown): void {
  if (error instanceof OntologyDocumentError) {
    res.status(error.status).json({
      code: error.code,
      message: error.message,
      error: error.code,
    });
    return;
  }
  if (respondDuplicateKey(res, error)) {
    return;
  }
  const message = error instanceof Error ? error.message : 'Unexpected ontology error.';
  res.status(500).json({ code: 'WRITE_FAILED', message, error: 'WRITE_FAILED' });
}

export function createOntologyDocumentHandlers(): OntologyDocumentHandlers {
  const list: RequestHandler = async (_req, res) => {
    try {
      const ontologies = await listOntologyDocuments();
      res.status(200).json({ ontologies });
    } catch (error) {
      sendError(res, error);
    }
  };

  const getOne: RequestHandler = async (req, res) => {
    try {
      const ontology = await getOntologyDocument(String(req.params.id));
      res.status(200).json({ ontology });
    } catch (error) {
      sendError(res, error);
    }
  };

  const getRevision: RequestHandler = async (req, res) => {
    try {
      const revision = await getOntologyRevision(String(req.params.id));
      res.status(200).json(revision);
    } catch (error) {
      sendError(res, error);
    }
  };

  const create: RequestHandler = async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        content?: string;
        slug?: string;
        displayName?: string;
        source?: 'manual' | 'import' | 'migrated-file';
      };
      const ontology = await createOntologyDocument({
        content: body.content,
        slug: body.slug,
        displayName: body.displayName,
        source: body.source,
        actorId: actorId(req),
      });
      res.status(201).json({ ontology });
    } catch (error) {
      sendError(res, error);
    }
  };

  const update: RequestHandler = async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        content?: string;
        expectedRevision?: number;
        products?: Array<{
          id: string;
          name: string;
          code: string;
          entityNames: string[];
          thumbnail?: string;
          createdAt: string;
          updatedAt: string;
        }>;
        recordVersion?: boolean;
      };
      if (typeof body.content !== 'string' || typeof body.expectedRevision !== 'number') {
        throw new OntologyDocumentError(
          'content and expectedRevision are required.',
          400,
          'INVALID_INPUT',
        );
      }
      const ontology = await updateOntologyDocument(String(req.params.id), {
        content: body.content,
        expectedRevision: body.expectedRevision,
        products: body.products,
        actorId: actorId(req),
        recordVersion: body.recordVersion === true,
      });
      res.status(200).json({ ontology });
    } catch (error) {
      sendError(res, error);
    }
  };

  const saveWithBinding = (publish: boolean): RequestHandler => async (req, res) => {
    try {
      const { content, expectedRevision, products, binding = null, source } = req.body ?? {};
      if (typeof content !== 'string' || !Number.isInteger(expectedRevision) || expectedRevision < 1) {
        throw new OntologyDocumentError('content and expectedRevision are required.', 400, 'INVALID_INPUT');
      }
      // Agents label their own versions; the editor omits it and stays `manual`.
      if (source !== undefined && !ONTOLOGY_VERSION_SOURCES.includes(source)) {
        throw new OntologyDocumentError('Invalid version source.', 400, 'INVALID_INPUT');
      }
      if (binding !== null && (
        typeof binding.content !== 'string' || !binding.content.trim() ||
        (binding.id === undefined
          ? binding.expectedRevision !== undefined
          : typeof binding.id !== 'string' || !binding.id.trim() ||
            !Number.isInteger(binding.expectedRevision) || binding.expectedRevision < 1)
      )) {
        throw new OntologyDocumentError('Invalid binding draft.', 400, 'INVALID_INPUT');
      }
      const result = await saveOntologyWithBinding(String(req.params.id), {
        content, expectedRevision, products, binding,
        ...(source === undefined ? {} : { source: source as OntologyVersionSource }),
        actorId: actorId(req),
      }, publish);
      res.status(publish ? 201 : 200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  const apply: RequestHandler = async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        content?: string;
        expectedRevision?: number;
        products?: Array<{
          id: string;
          name: string;
          code: string;
          entityNames: string[];
          thumbnail?: string;
          createdAt: string;
          updatedAt: string;
        }>;
      };
      if (typeof body.content !== 'string' || typeof body.expectedRevision !== 'number') {
        throw new OntologyDocumentError(
          'content and expectedRevision are required.',
          400,
          'INVALID_INPUT',
        );
      }
      const ontology = await applyOntologyVersion(String(req.params.id), {
        content: body.content,
        expectedRevision: body.expectedRevision,
        products: body.products,
        actorId: actorId(req),
      });
      res.status(200).json({ ontology });
    } catch (error) {
      sendError(res, error);
    }
  };

  const remove: RequestHandler = async (req, res) => {
    try {
      const result = await deleteOntologyDocument(String(req.params.id));
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  const listVersions: RequestHandler = async (req, res) => {
    try {
      const ontology = await getOntologyDocument(String(req.params.id));
      const listed = await listOntologyVersions(ontology.id);
      res.status(200).json(listed);
    } catch (error) {
      sendError(res, error);
    }
  };

  const getVersion: RequestHandler = async (req, res) => {
    try {
      const versionNumber = Number(req.params.versionNumber);
      if (!Number.isInteger(versionNumber) || versionNumber < 1) {
        throw new OntologyDocumentError('versionNumber must be a positive integer.', 400, 'INVALID_INPUT');
      }
      const ontology = await getOntologyDocument(String(req.params.id));
      const version = await getOntologyVersion(ontology.id, versionNumber);
      if (!version) {
        throw new OntologyDocumentError('Ontology version not found.', 404, 'NOT_FOUND');
      }
      res.status(200).json({ version });
    } catch (error) {
      sendError(res, error);
    }
  };

  return {
    list,
    getOne,
    getRevision,
    create,
    update,
    publish: saveWithBinding(true),
    saveDraft: saveWithBinding(false),
    apply,
    remove,
    listVersions,
    getVersion,
  };
}
