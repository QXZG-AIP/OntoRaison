import type { RequestHandler } from 'express';
import type { TCaliberUnitInput } from '@ontology/shared';
import { respondDuplicateKey } from '../../storage/errors.js';
import { ConfirmationError } from './types.js';
import {
  confirmCaliber,
  listConfirmations,
  removeConfirmation,
  syncConfirmations,
  unconfirmCaliber,
} from './service.js';

export type ConfirmationHandlers = {
  list: RequestHandler;
  sync: RequestHandler;
  confirm: RequestHandler;
  unconfirm: RequestHandler;
  remove: RequestHandler;
};

function sendError(res: Parameters<RequestHandler>[1], error: unknown): void {
  if (error instanceof ConfirmationError) {
    res.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  if (respondDuplicateKey(res, error)) {
    return;
  }
  const message = error instanceof Error ? error.message : 'Unexpected confirmation error.';
  res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
}

export function createConfirmationHandlers(): ConfirmationHandlers {
  const list: RequestHandler = async (req, res) => {
    try {
      const result = await listConfirmations(String(req.params.id));
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  const sync: RequestHandler = async (req, res) => {
    try {
      const body = (req.body ?? {}) as { units?: unknown; sourceSession?: unknown };
      if (!Array.isArray(body.units)) {
        throw new ConfirmationError('units must be an array.', 400, 'INVALID_INPUT');
      }
      const sourceSession =
        typeof body.sourceSession === 'string' ? body.sourceSession : undefined;
      const result = await syncConfirmations(
        String(req.params.id),
        body.units as TCaliberUnitInput[],
        sourceSession,
      );
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  const confirm: RequestHandler = async (req, res) => {
    try {
      const body = (req.body ?? {}) as { userQuote?: unknown; sourceSession?: unknown };
      const confirmation = await confirmCaliber(String(req.params.id), String(req.params.unitId), {
        userQuote: typeof body.userQuote === 'string' ? body.userQuote : undefined,
        sourceSession: typeof body.sourceSession === 'string' ? body.sourceSession : undefined,
      });
      res.status(200).json({ confirmation });
    } catch (error) {
      sendError(res, error);
    }
  };

  const unconfirm: RequestHandler = async (req, res) => {
    try {
      const confirmation = await unconfirmCaliber(String(req.params.id), String(req.params.unitId));
      res.status(200).json({ confirmation });
    } catch (error) {
      sendError(res, error);
    }
  };

  const remove: RequestHandler = async (req, res) => {
    try {
      const result = await removeConfirmation(String(req.params.id), String(req.params.unitId));
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  };

  return { list, sync, confirm, unconfirm, remove };
}
