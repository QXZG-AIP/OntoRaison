import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { json } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';

/** Agent adapter. The returned link contains a record ID, never a prompt or credential. */
export async function createAudit({ base, web, token, input }) {
  if (!base) throw new Error('请配置 OntoRaison 的 API 地址');
  const service = new URL(base);
  const editor = web && new URL(web);
  for (const url of [service, editor].filter(Boolean)) {
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hash ||
      url.search
    )
      throw new Error('请使用无凭据、无查询参数的 HTTP(S) 地址');
  }
  const upload = input?.kind === 'numeric-audit-bundle';
  const route = upload ? '/audits' : '/audits/generate';
  const response = await fetch(service.href.replace(/\/+$/, '') + route, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(125000),
    headers: {
      'content-type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const reason = (await response.json().catch(() => null))?.code;
    if (reason === 'SKILL_UPDATED') throw new Error('技能已更新。请用原始输入重新获取技能。');
    if (response.status === 503) throw new Error('数值追溯暂不可用，请稍后重试。');
    if (reason === 'AUDIT_LICENSE_REQUIRED')
      throw new Error('当前实例未启用商业版自动审计，已有记录仍可查看。');
    throw new Error('OntoRaison 审计请求失败 HTTP ' + response.status);
  }
  const data = await response.json();
  if (response.status === 202 && data.status === 'needs_plan') {
    const { version, digest, instructions } = data.skill;
    return { status: 'needs_plan', version, skillDigest: digest, instructions };
  }
  const { id, title, count, bundle } = data;
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('未收到有效的审计记录 ID');
  if (editor) {
    editor.searchParams.set('tab', 'audit');
    editor.searchParams.set('auditId', id);
  }
  const results = bundle.audits.map(({ target, summary, graph, caveats }) => {
    const root = graph.nodes.find((n) => n.nodeId === graph.rootNodeId);
    return {
      value: target.value.display,
      summary,
      formula: root?.calculation?.template || root?.calculation?.expression,
      method: root?.method,
      caveats,
    };
  });
  return {
    status: 'ready',
    id,
    title,
    count,
    results,
    limitations: bundle.provenance.limitations,
    url: editor?.href,
  };
}

async function localPorts() {
  const ports = await readFile(new URL('../../../.dev.local.ports', import.meta.url), 'utf8')
    .then(JSON.parse)
    .catch(() => null);
  const port = (value, fallback) =>
    Number.isInteger(value) && value > 0 && value < 65536 ? value : fallback;
  return {
    api: 'http://127.0.0.1:' + port(ports?.api, 3088) + '/api',
    web: 'http://127.0.0.1:' + port(ports?.web, 3091),
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      'api-base-url': { type: 'string' },
      'web-url': { type: 'string' },
      answer: { type: 'string' },
      evidence: { type: 'string' },
      target: { type: 'string' },
    },
  });
  const input =
    values.answer !== undefined
      ? { answer: values.answer, evidence: values.evidence, target: values.target }
      : await json(process.stdin);
  const local = await localPorts();
  const base = values['api-base-url'] ?? process.env.ONTOLOGY_API_BASE_URL ?? local.api;
  const result = await createAudit({
    base,
    web:
      values['web-url'] ??
      process.env.ONTOLOGY_WEB_URL ??
      (base === local.api ? local.web : undefined),
    token: process.env.ONTOLOGY_ACCESS_TOKEN,
    input,
  });
  console.log(JSON.stringify(result));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
