import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAudit } from './numeric-audit.mjs';

test('the agent gets instructions once, then a usable explanation without requiring a UI', async (t) => {
  const id = 'a'.repeat(64);
  const api = {
    base: 'https://portal.example/api',
    token: 'agent',
    input: { answer: '开机率 75%', target: '75%' },
  };
  const skill = { version: '1.0.0', digest: 'v1', instructions: 'Produce a plan' };
  const saved = {
    id,
    title: '开机率',
    count: 1,
    bundle: {
      audits: [
        {
          target: { value: { display: '75%' } },
          summary: '15 台开机，共 20 台。',
          graph: {
            rootNodeId: 'root',
            nodes: [{ nodeId: 'root', calculation: { template: '15 / 20 = 75%' } }],
          },
          caveats: [],
        },
      ],
      provenance: { limitations: ['模拟'] },
    },
  };
  const call = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, api.base + '/audits/generate');
    assert.equal(opts.headers.Authorization, 'Bearer agent');
    const input = JSON.parse(opts.body);
    return input.plan
      ? Response.json(saved)
      : Response.json({ status: 'needs_plan', skill }, { status: 202 });
  });
  const task = await createAudit(api);
  assert.equal(task.status, 'needs_plan');
  assert.equal(task.instructions, skill.instructions);
  const input = { ...api.input, plan: {}, skillDigest: task.skillDigest };
  const record = await createAudit({ ...api, input });
  assert.equal(record.status, 'ready');
  assert.equal(record.results[0].formula, '15 / 20 = 75%');
  assert.equal(record.url, undefined);
  const link = await createAudit({ ...api, input, web: 'https://portal.example/editor' });
  assert.equal(link.url, 'https://portal.example/editor?tab=audit&auditId=' + id);
  assert.equal(call.mock.callCount(), 3);
});
