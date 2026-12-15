import { Router } from 'express';
import { auditRouter } from './modules/audit/router.js';
import { createOntologyDocumentHandlers } from './modules/ontology/documentHandlers.js';
import { createDatasourceHandlers } from './modules/datasource/handlers.js';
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

  router.use('/audits', requireJwtAuth, auditRouter());

  const ontologyRouter = Router();
  ontologyRouter.get('/', ontology.list);
  ontologyRouter.post('/', ontology.create);
  ontologyRouter.get('/:id/revision', ontology.getRevision);
  ontologyRouter.get('/:id/versions', ontology.listVersions);
  ontologyRouter.post('/:id/versions', ontology.saveVersion);
  ontologyRouter.get('/:id/versions/latest', ontology.latestVersion);
  ontologyRouter.get('/:id/versions/:versionNumber', ontology.getVersion);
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
