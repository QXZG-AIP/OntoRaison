import type { RequestHandler } from 'express';
import { redactSecrets } from '../datasource/crypto.js';
import { OntologyDocumentError } from './documentService.js';
import { buildReverseDraft, type ReverseDraftRequest } from './reverse.js';
import { listDatabaseSchema } from '../datasource/drivers.js';
import {
  loadDatasourceConfigByName,
} from '../datasource/service.js';

/**
 * POST /ontologies/generate/draft — read a registered datasource's schema and
 * return an ontology + binding *candidate*. Read-only over the datasource and
 * never persisted: saving goes through the existing create/publish flow, where
 * the standard validation gates still apply.
 */

type GenerateBody = {
  datasource?: unknown;
  includeTables?: unknown;
  ontologyName?: unknown;
};

export function createReverseDraftHandler(): RequestHandler {
  return async (req, res) => {
    try {
      const body = (req.body ?? {}) as GenerateBody;
      if (typeof body.datasource !== 'string' || !body.datasource.trim()) {
        throw new OntologyDocumentError('datasource is required.', 400, 'INVALID_INPUT');
      }
      const request: ReverseDraftRequest = {
        datasource: body.datasource.trim(),
        includeTables: Array.isArray(body.includeTables)
          ? body.includeTables.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
          : undefined,
        ontologyName: typeof body.ontologyName === 'string' ? body.ontologyName : undefined,
      };

      const config = await loadDatasourceConfigByName(request.datasource);
      if (!config) {
        throw new OntologyDocumentError(
          `Datasource "${request.datasource}" was not found.`,
          404,
          'NOT_FOUND',
        );
      }

      let schema;
      try {
        schema = await listDatabaseSchema(config);
      } catch (error) {
        const message = error instanceof Error ? redactSecrets(error.message) : 'Schema lookup failed.';
        res.status(502).json({ code: 'DRIVER_ERROR', message, error: 'DRIVER_ERROR' });
        return;
      }
      const draft = buildReverseDraft({
        schema: schema.map((table) => ({
          name: table.name,
          columns: table.columns.map((column) => ({
            name: column.name,
            type: column.type,
            primary: column.primary,
          })),
        })),
        datasource: request.datasource,
        datasourceType: config.type,
        ontologyName: request.ontologyName,
        includeTables: request.includeTables,
      });

      res.status(200).json({ draft });
    } catch (error) {
      if (error instanceof OntologyDocumentError) {
        res.status(error.status).json({ code: error.code, message: error.message, error: error.code });
        return;
      }
      const message = error instanceof Error ? error.message : 'Reverse generation failed.';
      res.status(500).json({ code: 'INTERNAL_ERROR', message, error: 'INTERNAL_ERROR' });
    }
  };
}