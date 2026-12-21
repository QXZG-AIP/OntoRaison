import { createHash } from 'node:crypto';
import { compile, loadSkill, type SkillState } from './skill.js';
import { Router, type Response } from 'express';
import type { AuditInput, AuditSummary, NumericAuditBundle } from '@ontology/shared';
import { isAuthDisabled, type AuthedRequest } from '../../auth.js';
import { getStore } from '../../storage/index.js';
import { InvalidBundle, parseBundle } from './validate.js';
import example from './example.json' with { type: 'json' };

function owner(req: AuthedRequest) {
  if (isAuthDisabled()) return 'local';
  if (!req.user?.id) throw new Error('Missing audit owner');
  return 'user:' + req.user.id;
}

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function handle(fn: (req: AuthedRequest, res: Response) => Promise<void>) {
  return (req: AuthedRequest, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    void fn(req, res).catch((err: unknown) => {
      if (err instanceof InvalidBundle) {
        res.status(422).json({ code: 'INVALID_BUNDLE', message: err.message });
      } else {
        res
          .status(503)
          .json({ code: 'AUDIT_UNAVAILABLE', message: '审计服务暂不可用，请稍后再试。' });
      }
    });
  };
}

async function save(
  who: string,
  id: string,
  source: 'generated' | 'import',
  bundle: NumericAuditBundle,
) {
  const payload = JSON.stringify(bundle);
  if (Buffer.byteLength(payload) > 3_000_000) throw new InvalidBundle('审计包过大，最大为 3 MB');
  const record: AuditSummary = {
    id,
    source,
    count: bundle.audits.length,
    createdAt: new Date().toISOString(),
    title: (bundle.provenance.title?.trim() || bundle.audits[0].target.description).slice(0, 100),
  };
  await getStore().audits.put({ ...record, owner: who, payload });
  return read(who, id);
}

async function read(who: string, id: string) {
  const row = await getStore().audits.get(who, id);
  if (!row) return null;
  return {
    id,
    source: row.source,
    title: row.title,
    count: row.count,
    createdAt: row.createdAt,
    bundle: JSON.parse(row.payload) as NumericAuditBundle,
  };
}

function input(body: unknown): AuditInput {
  const { answer, evidence = '', target = '' } = (body || {}) as AuditInput;
  if (
    typeof answer !== 'string' ||
    !answer.trim() ||
    answer.length > 80000 ||
    typeof evidence !== 'string' ||
    evidence.length > 120000 ||
    typeof target !== 'string' ||
    target.length > 500 ||
    (target && !answer.includes(target))
  ) {
    throw new InvalidBundle('需要有效的回答原文和证据，指定的目标必须出现在回答中。');
  }
  return { answer, evidence, target };
}

export function auditRouter(load: () => Promise<SkillState> = loadSkill, build = compile) {
  const router = Router();
  const running = new Map<string, Promise<unknown>>();
  router.get(
    '/capabilities',
    handle(async (_req, res) => {
      const { status, skill } = await load();
      res.json({ status, generate: !!skill, version: skill?.version });
    }),
  );
  router.get(
    '/',
    handle(async (req, res) => {
      res.json(await getStore().audits.list(owner(req)));
    }),
  );
  router.get(
    '/example',
    handle(async (_req, res) => {
      const bundle = parseBundle(example);
      res.json({
        id: 'example',
        source: 'example',
        count: bundle.audits.length,
        title: bundle.provenance.title,
        createdAt: bundle.generatedAt,
        bundle,
      });
    }),
  );
  router.get(
    '/:id',
    handle(async (req, res) => {
      const result = await read(owner(req), req.params.id);
      if (!result) {
        res.status(404).json({ code: 'NOT_FOUND', message: '审计记录不存在或无权查看。' });
        return;
      }
      res.json(result);
    }),
  );
  router.post(
    '/',
    handle(async (req, res) => {
      const who = owner(req);
      const bundle = parseBundle(req.body);
      res.json(await save(who, digest([who, 'import', bundle]), 'import', bundle));
    }),
  );
  router.post(
    '/generate',
    handle(async (req, res) => {
      const who = owner(req);
      // A chat host can look up an immutable message revision before the agent reads it.
      // Inline callers (including AOL) still key by their complete input.
      const { sourceRef, target = '' } = req.body ?? {};
      if (
        sourceRef !== undefined &&
        (typeof sourceRef !== 'string' ||
          !/^[a-f0-9]{64}$/.test(sourceRef) ||
          typeof target !== 'string' ||
          target.length > 500)
      ) {
        throw new InvalidBundle('无效的回答版本或追溯目标。');
      }
      const inline = sourceRef ? undefined : input(req.body);
      const id = digest([who, 'generate', inline ?? { sourceRef, target }]);
      const previous = await read(who, id);
      if (previous) {
        res.json(previous);
        return;
      }
      const { status, skill } = await load();
      if (!skill) {
        res.status(status === 'unavailable' ? 503 : 403).json({
          code: 'AUDIT_LICENSE_REQUIRED',
          status,
          message:
            status === 'unavailable'
              ? '暂时无法取得追溯技能，请稍后重试。'
              : '此实例尚未获取商业版数值追溯技能，已有记录仍可查看。',
        });
        return;
      }
      // The calling agent (not the platform or subscription server) constructs the plan.
      if (req.body.plan === undefined) {
        res.status(202).json({ status: 'needs_plan', skill });
        return;
      }
      if (req.body.skillDigest !== skill.digest) {
        res.status(409).json({ code: 'SKILL_UPDATED', message: '追溯技能已经更新，请重新获取。' });
        return;
      }
      const request = inline ?? input(req.body);
      let promise = running.get(id);
      if (!promise) {
        if (running.size >= 8) {
          res.status(429).json({ code: 'AUDIT_BUSY', message: '正在生成多份审计，请稍后再试。' });
          return;
        }
        promise = build(request, req.body.plan, skill)
          .then((raw) => {
            const bundle = parseBundle(raw);
            if (
              bundle.audits.some(
                (a) => !a.target.answerExcerpt || !request.answer.includes(a.target.answerExcerpt),
              ) ||
              (request.target &&
                !bundle.audits.some((a) => a.target.value.display === request.target))
            ) {
              throw new InvalidBundle('审计结果与原回答不一致，请重试。');
            }
            return save(who, id, 'generated', bundle);
          })
          .finally(() => running.delete(id));
        running.set(id, promise);
      }
      res.json(await promise);
    }),
  );
  return router;
}
