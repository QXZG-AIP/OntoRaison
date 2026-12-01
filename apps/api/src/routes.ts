import { Router } from 'express';
import { createOntologyDocumentHandlers } from './modules/ontology/documentHandlers.js';
import { createDatasourceHandlers } from './modules/datasource/handlers.js';
import { createBindingHandlers } from './modules/binding/handlers.js';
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
  ontologyRouter.post('/', ontology.create);
  ontologyRouter.get('/:id/revision', ontology.getRevision);
  ontologyRouter.get('/:id/versions', ontology.listVersions);
  ontologyRouter.get('/:id/versions/:versionNumber', ontology.getVersion);
  ontologyRouter.get('/:id', ontology.getOne);
  ontologyRouter.put('/:id', ontology.update);
  ontologyRouter.post('/:id/apply', ontology.apply);
  ontologyRouter.post('/:id/publish', ontology.publish);
  ontologyRouter.put('/:id/draft', ontology.saveDraft);
  ontologyRouter.delete('/:id', ontology.remove);
  ontologyRouter.get('/:id/bindings', bindings.list);
  ontologyRouter.post('/:id/bindings', bindings.create);
  ontologyRouter.put('/:id/bindings/:bindingId', bindings.update);
  ontologyRouter.delete('/:id/bindings/:bindingId', bindings.remove);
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
