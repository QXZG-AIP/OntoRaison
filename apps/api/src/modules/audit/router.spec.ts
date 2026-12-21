import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import type { AuthedRequest } from '../../auth.js';
import { initStorage, getStore } from '../../storage/index.js';
import { auditRouter } from './router.js';
import type { SkillState } from './skill.js';
import { parseBundle } from './validate.js';
import example from './example.json' with { type: 'json' };

let base: string;
let extension: SkillState = { status: 'community' };
const app = express();
app.use(
  express.json(),
  (req: AuthedRequest, _res, next) => {
    req.user = { id: req.header('user') } as AuthedRequest['user'];
    next();
  },
  auditRouter(async () => extension),
);
const server = app.listen(0, '127.0.0.1');
beforeAll(async () => {
  vi.stubEnv('AUTH_MODE', 'jwt');
  await initStorage({ driver: 'sqlite', file: ':memory:' });
  if (!server.listening) await once(server, 'listening');
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
});
afterAll(async () => {
  server.close();
  await getStore().close();
  vi.unstubAllEnvs();
});
function call(path: string, body?: unknown, user = 'foo') {
  return fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', user },
    body: body ? JSON.stringify(body) : undefined,
  });
}
// This request belongs to the plan below, independent of the editor's current demo.
const input = { answer: '共 20 台设备，15 台运行，开机率为 75%。', target: '75%' };
it('opens a demo and round trips a real skill export without rewriting numeric coverage', async () => {
  expect((await (await call('/example')).json()).bundle).toEqual(example);
  const raw = { ...example, coverage: { ...example.coverage, replies: 1 } };
  const saved = await (await call('/', raw)).json();
  expect(saved.bundle).toEqual(raw);
  expect((await (await call('/' + saved.id)).json()).bundle).toEqual(raw);
  expect(await (await call('/', undefined, 'bar')).json()).toEqual([]);
  expect((await call('/' + saved.id, undefined, 'bar')).status).toBe(404);
  expect((await call('/generate', input)).status).toBe(403);
});
it('rejects broken graphs and misleading scores', () => {
  for (const change of [
    (a: typeof example) => (a.audits[0].graph.edges[0].to = 'fake'),
    (a: typeof example) => (a.audits[0].graph.edges[0].to = a.audits[0].graph.rootNodeId),
    (a: typeof example) => (a.audits[0].graph.nodes[0].ontologyBasis = []),
    (a: typeof example) => (a.audits[0].confidence.percent = 100),
    (a: typeof example) => a.audits[0].graph.nodes.push(a.audits[0].graph.nodes[0]),
    (a: typeof example) => a.audits[0].graph.edges.pop(),
  ]) {
    const broken = structuredClone(example);
    change(broken);
    expect(() => parseBundle(broken)).toThrow();
  }
});
it('issues instructions to the agent, compiles locally and reuses the saved record for its owner', async () => {
  extension = {
    status: 'licensed',
    skill: { name: 'numeric-audit', version: '1.1.0', digest: 'v1', instructions: 'trace' },
  };
  expect((await call('/generate', { ...input, target: '110%' })).status).toBe(422);
  const pending = await call('/generate', input);
  expect(pending.status).toBe(202);
  expect((await pending.json()).skill.instructions).toBe('trace');
  expect((await call('/generate', { ...input, plan: {}, skillDigest: 'outdated' })).status).toBe(
    409,
  );
  expect(
    (await call('/generate', { ...input, skillDigest: 'v1', plan: { audits: [] } })).status,
  ).toBe(422);
  const plan = {
    title: '开机率',
    audits: [
      {
        target: { value: '75%', answerExcerpt: input.answer, description: '开机率' },
        summary: '按给定的十五台和二十台复算得到百分之七十五。',
        nodes: [
          {
            nodeId: 'n-result',
            value: '75%',
            title: '开机率',
            description: '设备开机率',
            kind: 'metric-result',
            method: '复核回答中原有的开机率，缺少独立数据。',
          },
        ],
      },
    ],
  };
  const records = await Promise.all(
    [1, 2].map(async () => (await call('/generate', { ...input, plan, skillDigest: 'v1' })).json()),
  );
  expect(records[0].bundle.kind).toBe('numeric-audit-bundle');
  expect(records[0].id).toBe(records[1].id);
  expect(records[0].bundle.generator).toMatchObject({ skillVersion: '1.1.0', skillDigest: 'v1' });
  const ref = { sourceRef: 'a'.repeat(64), target: input.target };
  expect((await call('/generate', { sourceRef: 'invalid' })).status).toBe(422);
  expect((await call('/generate', ref)).status).toBe(202);
  const deferred = { ...ref, skillDigest: 'v1', plan };
  expect((await call('/generate', deferred)).status).toBe(422);
  expect((await call('/generate', { ...deferred, answer: 'wrong' })).status).toBe(422);
  const saved = await (await call('/generate', { ...deferred, ...input })).json();
  expect(saved.bundle.kind).toBe('numeric-audit-bundle');
  expect(saved.id).not.toBe(records[0].id);
  extension = { status: 'expired' };
  expect((await (await call('/generate', ref)).json()).id).toBe(saved.id);
  expect((await call('/generate', ref, 'bar')).status).toBe(403);
  expect((await call('/generate', { ...ref, target: '' })).status).toBe(403);
  expect((await call('/generate', { ...ref, sourceRef: 'b'.repeat(64) })).status).toBe(403);
  expect((await call('/generate', input)).status).toBe(200);
  expect((await call('/generate', input, 'bar')).status).toBe(403);
  expect((await call('/generate', { ...input, evidence: 'different' })).status).toBe(403);
});
