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
import {
  getHeadOntologyVersion,
  getOntologyVersion,
  getOntologyVersionAgainst,
  listOntologyVersions,
} from './versionService.js';
import { getStore } from '../../storage/index.js';
import { respondDuplicateKey } from '../../storage/errors.js';
import type { AuthedRequest } from '../../auth.js';

export type OntologyDocumentHandlers = {
  list: RequestHandler;
  getOne: RequestHandler;
  getRevision: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  saveVersion: RequestHandler;
  latestVersion: RequestHandler;
  versionAgainst: RequestHandler;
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
        bindingContent?: unknown;
        slug?: string;
        displayName?: string;
        source?: 'manual' | 'import' | 'migrated-file';
      };
      if (body.bindingContent !== undefined &&
        (typeof body.bindingContent !== 'string' || !body.bindingContent.trim())) {
        throw new OntologyDocumentError('bindingContent must be non-empty text.', 400, 'INVALID_INPUT');
      }
      const ontology = await createOntologyDocument({
        content: body.content,
        bindingContent: body.bindingContent,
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

  const writeVersion = (update: boolean): RequestHandler => async (req, res) => {
    try {
      const { content, expectedRevision, products, binding, source, changeDescription } = req.body ?? {};
      if (typeof content !== 'string' || !Number.isInteger(expectedRevision) || expectedRevision < 1) {
        throw new OntologyDocumentError('content and expectedRevision are required.', 400, 'INVALID_INPUT');
      }
      // Agents label their own versions; the editor omits it and stays `manual`.
      if (source !== undefined && !ONTOLOGY_VERSION_SOURCES.includes(source)) {
        throw new OntologyDocumentError('Invalid version source.', 400, 'INVALID_INPUT');
      }
      if (binding != null && (
        typeof binding.content !== 'string' || !binding.content.trim() ||
        (binding.id === undefined
          ? binding.expectedRevision !== undefined
          : typeof binding.id !== 'string' || !binding.id.trim() ||
            !Number.isInteger(binding.expectedRevision) || binding.expectedRevision < 1)
      )) {
        throw new OntologyDocumentError('Invalid binding draft.', 400, 'INVALID_INPUT');
      }
      const input = {
        content, expectedRevision, products, binding, changeDescription,
        ...(source === undefined ? {} : { source: source as OntologyVersionSource }),
        actorId: actorId(req),
      };
      const id = String(req.params.id);
      if (update) {
        const ontology = await updateOntologyDocument(id, input);
        res.status(200).json({ ontology });
      } else {
        res.status(201).json(await saveOntologyWithBinding(id, input));
      }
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
    update: writeVersion(true),
    saveVersion: writeVersion(false),
    latestVersion: async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const id = String(req.params.id);
        if (await getStore().ontologies.revisionOf(id) === null) {
          throw new OntologyDocumentError('Ontology not found.', 404, 'NOT_FOUND');
        }
        const version = await getHeadOntologyVersion(id);
        if (!version) throw new OntologyDocumentError('No saved version yet.', 404, 'NOT_FOUND');
        res.json({ version });
      } catch (error) {
        sendError(res, error);
      }
    },
    apply,
    remove,
    listVersions,
    getVersion,
    versionAgainst: async (req, res) => {
      const versionNumber = Number(req.params.versionNumber);
      const againstNumber = Number(req.params.againstNumber);
      if (!Number.isInteger(versionNumber) || versionNumber < 1 ||
          !Number.isInteger(againstNumber) || againstNumber < 1) {
        sendError(
          res,
          new OntologyDocumentError(
            'versionNumber and againstNumber must be positive integers.',
            400,
            'INVALID_INPUT',
          ),
        );
        return;
      }
      try {
        const ontology = await getOntologyDocument(String(req.params.id));
        const diff = await getOntologyVersionAgainst(ontology.id, versionNumber, againstNumber);
        res.status(200).json({ diff });
      } catch (error) {
        sendError(res, error);
      }
    },
  };
}
