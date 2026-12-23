import { Router } from 'express';
import { createOntologyDocumentHandlers } from './modules/ontology/documentHandlers.js';
import { createReverseDraftHandler } from './modules/ontology/reverseHandlers.js';
import { createAnalysisHandlers } from './modules/analysis/handlers.js';
import { createDatasourceHandlers } from './modules/datasource/handlers.js';
import { createCsvImportHandler } from './modules/datasource/ingest.js';
import { QUERY_LOG_CAPACITY, readQueryLog } from './modules/datasource/queryLog.js';
import { createBindingHandlers } from './modules/binding/handlers.js';
import { createConfirmationHandlers } from './modules/confirmation/handlers.js';
import {
  exchangeHandler,
  loginHandler,
  logoutHandler,
  meHandler,
  refreshHandler,
} from './modules/auth/handlers.js';
import { requireAdmin, requireJwtAuth, type AuthedRequest } from './auth.js';
import { instantiateCallbackHandler } from './modules/aol/instantiateCallback.js';

export function createApiRouter(): Router {
  const router = Router();
  const ontology = createOntologyDocumentHandlers();
  const analyses = createAnalysisHandlers();
  const datasources = createDatasourceHandlers();
  const bindings = createBindingHandlers();
  const confirmations = createConfirmationHandlers();

  router.get('/health', (_req, res) => {
    res.status(200).json({ ok: true, service: 'ontology-platform' });
  });

  // Internal job webhook: only mounted when a shared secret is configured.
  const aolCallbackToken = process.env.AOL_CALLBACK_TOKEN?.trim();
  if (aolCallbackToken) {
    router.post(
      '/internal/aol/instantiate/callback',
      (req, res, next) => {
        if (req.header('x-aol-callback-token') !== aolCallbackToken) {
          res.status(401).json({ ok: false, error: 'invalid callback token' });
          return;
        }
        next();
      },
      instantiateCallbackHandler,
    );
  }

  router.post('/auth/login', (req, res) => {
    void loginHandler(req, res);
  });
  router.post('/auth/refresh', (req, res) => {
    void refreshHandler(req, res);
  });
  router.post('/auth/exchange', (req, res) => {
    void exchangeHandler(req, res);
  });
  router.post('/auth/logout', (req, res) => {
    void logoutHandler(req, res);
  });

  router.get('/me', requireJwtAuth, requireAdmin, (req: AuthedRequest, res) => {
    meHandler(req, res);
  });

  const ontologyRouter = Router();
  ontologyRouter.get('/', ontology.list);
  ontologyRouter.post('/generate/draft', createReverseDraftHandler());
  ontologyRouter.post('/', ontology.create);
  ontologyRouter.get('/:id/revision', ontology.getRevision);
  ontologyRouter.get('/:id/versions', ontology.listVersions);
  ontologyRouter.post('/:id/versions', ontology.saveVersion);
  ontologyRouter.get('/:id/versions/latest', ontology.latestVersion);
  ontologyRouter.get('/:id/versions/:versionNumber', ontology.getVersion);
  ontologyRouter.get('/:id/versions/:versionNumber/against/:againstNumber', ontology.versionAgainst);

  // mergeParams is required: mounted under '/ontologies/:id/analyses', the
  // handlers read `req.params.id`. Without it Express 4 drops the mount-path
  // param and every analysis endpoint 404s with "Ontology not found."
  const analysisRouter = Router({ mergeParams: true });
  analysisRouter.get('/', analyses.list);
  analysisRouter.post('/', analyses.create);
  analysisRouter.get('/:analysisId', analyses.getOne);
  analysisRouter.post('/:analysisId/rerun', analyses.rerun);
  analysisRouter.delete('/:analysisId', analyses.remove);
  router.use('/ontologies/:id/analyses', analysisRouter);
  ontologyRouter.get('/:id', ontology.getOne);
  ontologyRouter.put('/:id', ontology.update);
  ontologyRouter.post('/:id/apply', ontology.apply);
  ontologyRouter.post('/:id/publish', ontology.saveVersion);
  // Older editors used this specifically for unpublished writes. Never turn
  // their background saves into live versions without an explicit save.
  ontologyRouter.put('/:id/draft', (_req, res) => {
    res.status(410).json({ code: 'DRAFT_RETIRED', message: 'Save a version with POST /ontologies/:id/versions.' });
  });
  ontologyRouter.delete('/:id', ontology.remove);
  ontologyRouter.get('/:id/bindings', bindings.list);
  ontologyRouter.post('/:id/bindings', bindings.create);
  ontologyRouter.post('/:id/bindings/from-datasource', bindings.fromDatasource);
  ontologyRouter.put('/:id/bindings/:bindingId', bindings.update);
  ontologyRouter.delete('/:id/bindings/:bindingId', bindings.remove);
  ontologyRouter.get('/:id/confirmations', confirmations.list);
  ontologyRouter.put('/:id/confirmations', confirmations.sync);
  ontologyRouter.post('/:id/confirmations/:unitId/confirm', confirmations.confirm);
  ontologyRouter.post('/:id/confirmations/:unitId/unconfirm', confirmations.unconfirm);
  ontologyRouter.delete('/:id/confirmations/:unitId', confirmations.remove);
  router.use('/ontologies', ontologyRouter);

  const datasourceRouter = Router();
  datasourceRouter.get('/', datasources.list);
  datasourceRouter.post('/import', createCsvImportHandler());
  // In-memory audit ring; newest first, optional ?datasource=<id> filter.
  datasourceRouter.get('/_query_log', (_req, res) => {
    const filter = typeof _req.query.datasource === 'string' ? _req.query.datasource : undefined;
    res.status(200).json({ entries: readQueryLog(filter), capacity: QUERY_LOG_CAPACITY });
  });
  datasourceRouter.post('/test', datasources.test);
  datasourceRouter.post('/', datasources.create);
  datasourceRouter.get('/:id/schema', datasources.schema);
  datasourceRouter.get('/:id/tables', datasources.tables);
  datasourceRouter.get('/:id/views', datasources.views);
  datasourceRouter.get('/:id/columns', datasources.columns);
  datasourceRouter.post('/:id/query', datasources.query);
  datasourceRouter.get('/:id', datasources.getOne);
  datasourceRouter.put('/:id', datasources.update);
  datasourceRouter.delete('/:id', datasources.remove);
  router.use('/datasources', datasourceRouter);

  return router;
}
