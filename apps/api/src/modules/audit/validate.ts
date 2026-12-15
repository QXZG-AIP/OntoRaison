import { Ajv2020 } from 'ajv/dist/2020.js';
import type { NumericAuditBundle } from '@ontology/shared';
import schema from './numeric-audit.schema.json' with { type: 'json' };

const ajv = new Ajv2020({ strict: false, ownProperties: true });
ajv.addFormat(
  'date-time',
  (s: string) => /^\d{4}-\d\d-\d\dT/.test(s) && Number.isFinite(Date.parse(s)),
);
const validate = ajv.compile<NumericAuditBundle>(schema);

export class InvalidBundle extends Error {}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new InvalidBundle(message);
}

export function parseBundle(value: unknown): NumericAuditBundle {
  // Some v1 skill exports store the reply count instead of the list.
  // Only adapt the validation input. Persist and return the original JSON.
  const replies = (value as { coverage?: { replies?: unknown } })?.coverage?.replies;
  const normalized =
    typeof replies === 'number' && Number.isSafeInteger(replies) && replies >= 0
      ? {
          ...(value as object),
          coverage: { ...(value as { coverage: object }).coverage, replies: [] },
        }
      : value;
  if (!validate(normalized)) {
    const err = validate.errors?.[0];
    throw new InvalidBundle(
      '审计包格式错误 ' + (err?.instancePath || '/') + ' ' + (err?.message || ''),
    );
  }
  check(normalized.schemaVersion.startsWith('1.'), '需要 numeric-audit-bundle 1.x');
  const audits = normalized.audits;
  const ids = new Set(audits.map((a) => a.auditId));
  check(ids.size === audits.length && audits.length <= 200, '审计 ID 重复或数量超过限制');
  const sources = new Set(normalized.datasources.map((d) => d.datasourceId));
  const queries = new Map(normalized.sqlLibrary.map((q) => [q.sqlId, q.datasourceId]));
  check(
    sources.size === normalized.datasources.length && queries.size === normalized.sqlLibrary.length,
    '数据源或 SQL 标识重复',
  );
  const { checks, total, passed, allPassed } = normalized.consistency;
  check(
    checks.length === total &&
      checks.filter((item) => item.passed).length === passed &&
      (total === 0 || allPassed === (passed === total)),
    '一致性检查汇总与明细不符',
  );
  for (const { graph, confidence } of audits) {
    const { nodes, edges, rootNodeId } = graph;
    const levels = new Map(nodes.map((n) => [n.nodeId, n.depth]));
    check(nodes.length <= 2000 && edges.length <= 8000, '单图最多 2000 个节点、8000 条边');
    check(
      levels.size === nodes.length && levels.get(rootNodeId) === 0,
      '根节点不存在或节点 ID 重复',
    );
    const inputs = new Set<string>();
    const connected = new Set<string>([rootNodeId]);
    const adjacent = new Map(nodes.map((n) => [n.nodeId, new Set<string>()]));
    for (const edge of edges) {
      const from = levels.get(edge.from),
        to = levels.get(edge.to);
      check(from != null && to != null, '连线引用了不存在的节点');
      adjacent.get(edge.from)!.add(edge.to);
      adjacent.get(edge.to)!.add(edge.from);
      if (edge.kind === 'depends_on') {
        check(from < to, '依赖关系成环或层级错误');
        inputs.add(JSON.stringify([edge.from, edge.to]));
      }
    }
    for (const id of connected) {
      for (const neighbor of adjacent.get(id)!) connected.add(neighbor);
    }
    check(connected.size === nodes.length, '存在未连接到结果的节点');
    let score = 0;
    for (const node of nodes) {
      check(node.score === (node.ontologyBasis.length ? 2 : 1), '本体依据与节点得分不符');
      score += node.score;
      check(!node.refAuditId || ids.has(node.refAuditId), '关联的审计项不存在');
      for (const input of node.calculation?.inputs ?? []) {
        check(inputs.has(JSON.stringify([node.nodeId, input.nodeId])), '计算输入与依赖图不一致');
      }
      const f = node.dataFetch;
      if (f)
        check(
          sources.has(f.datasourceId) && queries.get(f.sqlRef) === f.datasourceId,
          '取数记录缺少匹配的数据源或 SQL',
        );
    }
    check(
      confidence.score === score &&
        confidence.max === nodes.length * 2 &&
        confidence.nodeCount === nodes.length &&
        confidence.fullScoreNodes === score - nodes.length &&
        Math.abs(confidence.percent - (score * 100) / confidence.max) < 0.051,
      '节点分值与置信度不一致',
    );
  }
  return value as NumericAuditBundle;
}
