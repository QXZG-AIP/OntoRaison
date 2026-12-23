import type { RequestHandler } from 'express';
import type { AuthedRequest } from '../../auth.js';
import {
  AnalysisError,
  createAnalysis,
  deleteAnalysis,
  getAnalysis,
  listAnalyses,
  rerunAnalysis,
} from './service.js';

export type AnalysisHandlers = {
  list: RequestHandler;
  getOne: RequestHandler;
  create: RequestHandler;
  rerun: RequestHandler;
  remove: RequestHandler;
};

function actorId(req: AuthedRequest): string | undefined {
  const user = req.user as { id?: string } | undefined;
  return typeof user?.id === 'string' ? user.id : undefined;
}

function sendError(res: Parameters<RequestHandler>[1], error: unknown): void {
  if (error instanceof AnalysisError) {
    res.status(error.status).json({ code: error.code, message: error.message, error: error.code });
    return;
  }
  const message = error instanceof Error ? error.message : 'Unexpected analysis error.';
  res.status(500).json({ code: 'INTERNAL_ERROR', message, error: 'INTERNAL_ERROR' });
}

export function createAnalysisHandlers(): AnalysisHandlers {
  const list: RequestHandler = async (req, res) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      res.status(200).json(await listAnalyses(String(req.params.id), { search }));
    } catch (error) {
      sendError(res, error);
    }
  };

  const getOne: RequestHandler = async (req, res) => {
    try {
      res.status(200).json(await getAnalysis(String(req.params.id), String(req.params.analysisId)));
    } catch (error) {
      sendError(res, error);
    }
  };

  const create: RequestHandler = async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const created = await createAnalysis({
        ontologyId: String(req.params.id),
        title: typeof body.title === 'string' ? body.title : '',
        question: typeof body.question === 'string' ? body.question : undefined,
        ontologyVersionNumber:
          typeof body.ontologyVersionNumber === 'number' ? body.ontologyVersionNumber : undefined,
        bindingId: typeof body.bindingId === 'string' ? body.bindingId : null,
        datasourceName: typeof body.datasourceName === 'string' ? body.datasourceName : '',
        sql: body.sql,
        result: body.result as never,
        actorId: actorId(req as AuthedRequest),
      });
      res.status(201).json(created);
    } catch (error) {
      sendError(res, error);
    }
  };

  const rerun: RequestHandler = async (req, res) => {
    try {
      res.status(200).json(await rerunAnalysis(String(req.params.id), String(req.params.analysisId)));
    } catch (error) {
      sendError(res, error);
    }
  };

  const remove: RequestHandler = async (req, res) => {
    try {
      res.status(200).json(await deleteAnalysis(String(req.params.id), String(req.params.analysisId)));
    } catch (error) {
      sendError(res, error);
    }
  };

  return { list, getOne, create, rerun, remove };
}