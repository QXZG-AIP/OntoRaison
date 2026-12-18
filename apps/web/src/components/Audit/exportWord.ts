import type { AuditNode, NumericAudit, SavedAudit } from '@ontology/shared';
import { KIND_LABEL } from './Graph';

// 导出成 Word 可打开的单文件文档（HTML 内容 + application/msword）。不引额外依赖，
// 排版用 Word 兼容的内联样式与 <style> 块完成，双击即可用 Word/WPS 打开并继续编辑。
const SEVERITY_RANK: Record<string, number> = { 高: 3, 中: 2, 低: 1 };
const SEVERITY_COLOR: Record<string, string> = { 高: '#c0392b', 中: '#b26a00', 低: '#7a8694' };
const SOURCE_LABEL: Record<string, string> = {
  example: '示例数据',
  import: '技能记录',
  generated: '自动生成',
};
const SQL_SOURCE_LABEL: Record<string, string> = {
  original: '会话导出原文',
  reconstructed: '按本体口径重建',
};

function esc(text: unknown) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeName(text: string) {
  return (
    (text || '')
      .replace(/[\\/:*?"<>|\n\r]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || '审计报告'
  );
}

function renderNode(node: AuditNode, bundle: SavedAudit['bundle']) {
  const source = bundle.datasources.find((d) => d.datasourceId === node.dataFetch?.datasourceId);
  const query = bundle.sqlLibrary.find((q) => q.sqlId === node.dataFetch?.sqlRef);
  const label = KIND_LABEL[node.kind] ?? node.kind;
  const parts: string[] = [
    `<div class="node"><h3><span class="badge">${esc(label)}</span>${esc(node.title)}</h3>`,
    `<div class="node-value">${esc(node.value.display)}</div>`,
    `<p class="node-desc">${esc(node.description)}</p>`,
    `<h4>取值方法</h4><p>${esc(node.method)}</p>`,
  ];

  if (node.calculation) {
    const c = node.calculation;
    parts.push('<h4>计算过程</h4>');
    if (c.template) parts.push(`<pre>${esc(c.template)}</pre>`);
    if (c.expression && c.expression !== c.template) parts.push(`<pre>${esc(c.expression)}</pre>`);
    if (c.inputs.length) {
      const rows = c.inputs
        .map((i) => `<tr><td>${esc(i.label)}</td><td class="num">${esc(i.value)}</td></tr>`)
        .join('');
      parts.push(
        `<table><thead><tr><th>上游输入</th><th>值</th></tr></thead><tbody>${rows}</tbody></table>`,
      );
    }
    if (c.note) parts.push(`<p class="muted">${esc(c.note)}</p>`);
  }

  parts.push(`<h4>本体依据</h4><p>${esc(node.scoreReason)}</p>`);
  for (const b of node.ontologyBasis) {
    parts.push(
      `<div class="basis"><b>${esc(b.title || b.ref)}</b>` +
        `<blockquote>${esc(b.quote)}</blockquote>` +
        `<p class="muted">${esc(b.source)} · ${esc(b.ref)}</p></div>`,
    );
  }

  if (node.dataFetch) {
    parts.push('<h4>数据来源</h4>');
    parts.push(
      `<p>${esc(source?.name)} · ${esc(source?.type)}${source?.database ? ' · ' + esc(source.database) : ''}</p>`,
    );
    if (query?.sql) {
      parts.push(
        `<p class="muted">${esc(query.name || node.dataFetch.sqlRef)} · SQL</p>` +
          `<pre>${esc(query.sql)}</pre>`,
      );
      if (query.sqlTextSource) {
        const srcLabel = SQL_SOURCE_LABEL[query.sqlTextSource] ?? query.sqlTextSource;
        parts.push(
          `<p class="muted">${esc(srcLabel)}${query.sqlTextSourceNote ? ' · ' + esc(query.sqlTextSourceNote) : ''}</p>`,
        );
      }
    }
    if (node.dataFetch.params.length) {
      const rows = node.dataFetch.params
        .map(
          (p) =>
            `<tr><td><code>${esc(p.key)}</code></td><td class="num">${esc(String(p.value))}</td><td class="muted">${esc(p.meaning)}</td></tr>`,
        )
        .join('');
      parts.push(
        `<table><thead><tr><th>参数</th><th>值</th><th>含义</th></tr></thead><tbody>${rows}</tbody></table>`,
      );
    }
    if (node.dataFetch.rowsRead != null) parts.push(`<p class="muted">读取 ${node.dataFetch.rowsRead} 行</p>`);
    if (node.dataFetch.note) parts.push(`<p class="muted">${esc(node.dataFetch.note)}</p>`);
  }

  parts.push('</div>');
  return parts.join('');
}

function layerTitle(depth: number, maxDepth: number) {
  const n = depth + 1;
  if (depth === 0) return `第 ${n} 层 · 最终结果`;
  if (depth === 1 && maxDepth > 1) return `第 ${n} 层 · 直接计算依据`;
  if (depth === maxDepth) return `第 ${n} 层 · 底层取数与明细`;
  return `第 ${n} 层 · 上游依据`;
}

function renderLayers(audit: NumericAudit, bundle: SavedAudit['bundle']) {
  const { graph } = audit;
  const maxDepth = graph.nodes.reduce((m, n) => Math.max(m, n.depth), 0);
  const layers: string[] = [];
  for (let depth = 0; depth <= maxDepth; depth++) {
    const layerNodes = graph.nodes.filter((n) => n.depth === depth);
    if (!layerNodes.length) continue;
    layers.push(
      `<h3 class="layer">${layerTitle(depth, maxDepth)} · ${layerNodes.length} 个节点</h3>` +
        layerNodes.map((n) => renderNode(n, bundle)).join(''),
    );
  }
  return layers.join('');
}

function renderAuditSection(
  audit: NumericAudit,
  bundle: SavedAudit['bundle'],
  index: number,
  total: number,
) {
  const { confidence, graph } = audit;
  const pageBreak = index > 0 ? ' style="page-break-before: always"' : '';
  const label = total > 1 ? `数据 ${index + 1} / ${total} · ` : '';
  return (
    `<h2 class="audit"${pageBreak}>${label}${esc(audit.target.description)}</h2>` +
    `<div class="result">${esc(audit.target.value.display)}</div>` +
    `<p class="meta">置信度 ${confidence.percent}%（${esc(confidence.level)}）· 依据评分 ${confidence.score}/${confidence.max} · ${confidence.fullScoreNodes}/${confidence.nodeCount} 节点满分</p>` +
    `<h3 class="section">总体描述</h3><p>${esc(audit.summary)}</p>` +
    `<h3 class="section">回答原文</h3><blockquote>${esc(audit.target.answerExcerpt)}</blockquote>` +
    `<h3 class="section">计算链路 · ${graph.nodes.length} 个节点</h3>` +
    renderLayers(audit, bundle)
  );
}

export function exportWord(record: SavedAudit) {
  const { bundle } = record;
  const audits = bundle.audits;
  const risks = [...bundle.weakSpots].sort(
    (a, b) => (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0),
  );
  const gaps = bundle.coverage.notAudited;
  const { checks, total, passed } = bundle.consistency;

  // 汇总所有数值审计用到的数据源与 SQL（取并集）。
  const dsIds = new Set<string>();
  const sqlIds = new Set<string>();
  for (const audit of audits) {
    for (const node of audit.graph.nodes) {
      if (node.dataFetch?.datasourceId) dsIds.add(node.dataFetch.datasourceId);
      if (node.dataFetch?.sqlRef) sqlIds.add(node.dataFetch.sqlRef);
    }
  }

  const datasources = bundle.datasources.filter((d) => dsIds.has(d.datasourceId));
  const sqlLibrary = bundle.sqlLibrary.filter((q) => sqlIds.has(q.sqlId));

  // 局限说明：整包级局限 + 各审计各自 caveats 的并集。
  const limits = Array.from(
    new Set([
      ...(bundle.provenance.limitations ?? []),
      ...audits.reduce<string[]>((acc, a) => acc.concat(a.caveats), []),
    ]),
  );

  const auditHtml = audits.map((a, i) => renderAuditSection(a, bundle, i, audits.length)).join('');

  const riskHtml = risks.length
    ? risks
        .map((r) => {
          const color = SEVERITY_COLOR[r.severity] ?? SEVERITY_COLOR['低'];
          return (
            `<div class="risk"><strong><span class="sev" style="background:${color}">${esc(r.severity)}</span>${esc(r.claim)}</strong>` +
            `<p><b>风险：</b>${esc(r.issue)}</p><p><b>建议：</b>${esc(r.suggestion)}</p></div>`
          );
        })
        .join('')
    : '<p class="muted">没有识别到明显风险点。</p>';

  const checkHtml =
    total > 0
      ? checks
          .map(
            (c) =>
              `<p class="check ${c.passed ? 'ok' : ''}"><strong>${c.passed ? '通过' : '未通过'} · ${esc(c.name)}</strong><br/><span class="muted">${esc(c.detail)}</span></p>`,
          )
          .join('')
      : '<p class="muted">无一致性检查项。</p>';

  const limitHtml =
    limits.length > 0
      ? `<ul>${limits.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
      : '<p class="muted">无局限说明。</p>';

  const gapHtml = gaps.length
    ? gaps
        .map(
          (g) =>
            `<p class="check"><strong>未审计 · ${esc(g.number ?? '')}</strong><br/><span class="muted">${esc(g.reason ?? '')}</span></p>`,
        )
        .join('')
    : '<p class="muted">无未审计数值。</p>';

  const datasourceHtml = datasources.length
    ? datasources
        .map((d) => `<li>${esc(d.name)} · ${esc(d.type)}${d.database ? ' · ' + esc(d.database) : ''}</li>`)
        .join('')
    : '<li>无</li>';

  const sqlHtml = sqlLibrary.length
    ? sqlLibrary
        .map(
          (q) =>
            `<div class="sql"><p class="muted">${esc(q.name)}${q.sqlTextSource ? ' · ' + esc(SQL_SOURCE_LABEL[q.sqlTextSource] ?? q.sqlTextSource) : ''}</p><pre>${esc(q.sql)}</pre></div>`,
        )
        .join('')
    : '<p class="muted">无</p>';

  const title = record.title || bundle.provenance.title || audits[0]?.target.description || '数值审计报告';

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 2.5cm; }
  body { font-family: "Microsoft YaHei", "PingFang SC", "SimSun", sans-serif; font-size: 10.5pt; color: #1f2937; line-height: 1.7; margin: 2.5cm; }
  h1 { font-size: 18pt; color: #087967; border-bottom: 2px solid #087967; padding-bottom: 8px; margin: 0 0 4px; }
  .sub { color: #586b78; font-size: 11pt; margin: 4px 0 0; }
  .result { font-size: 22pt; font-weight: 700; color: #087967; margin: 14px 0 2px; }
  .meta { color: #8a97a0; font-size: 9pt; margin: 0 0 18px; }
  h2 { font-size: 13pt; color: #087967; background: #e6f6f1; padding: 6px 12px; margin: 24px 0 10px; border-left: 4px solid #087967; }
  h2.audit { font-size: 14pt; color: #fff; background: #087967; border-left: none; padding: 8px 14px; margin: 0 0 12px; }
  h3 { font-size: 11.5pt; color: #182834; margin: 16px 0 6px; }
  h3.section { color: #087967; font-size: 12pt; margin: 18px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #bcd9d0; }
  h3.layer { color: #087967; font-size: 11.5pt; margin: 18px 0 8px; padding-bottom: 4px; border-bottom: 1px dashed #bcd9d0; }
  h4 { font-size: 10.5pt; color: #087967; margin: 12px 0 4px; }
  p { margin: 4px 0; }
  pre { font-family: "SFMono-Regular", Consolas, monospace; font-size: 9pt; background: #f5f7f9; border: 1px solid #e3e8ec; padding: 8px; white-space: pre-wrap; word-break: break-word; }
  blockquote { margin: 6px 0; padding: 6px 12px; border-left: 3px solid #cbd5dc; color: #4b5b66; background: #f7f9fb; }
  table { border-collapse: collapse; width: 100%; margin: 8px 0; }
  th, td { border: 1px solid #dde5ea; padding: 5px 8px; text-align: left; font-size: 9.5pt; vertical-align: top; }
  th { background: #f0f4f6; }
  td.num { white-space: nowrap; }
  .badge { display: inline-block; background: #087967; color: #fff; font-size: 8.5pt; padding: 1px 6px; border-radius: 3px; margin-right: 8px; }
  .node { border: 1px solid #e3e8ec; border-radius: 6px; padding: 12px 14px; margin: 12px 0; }
  .node-value { font-size: 13pt; font-weight: 700; color: #182834; margin: 4px 0; }
  .node-desc { color: #586b78; }
  .muted { color: #8a97a0; font-size: 9pt; }
  .risk { border: 1px solid #f0d9c0; border-left: 4px solid #b26a00; background: #fffaf3; padding: 10px 12px; margin: 10px 0; }
  .sev { display: inline-block; font-size: 9pt; font-weight: 700; padding: 1px 8px; border-radius: 3px; color: #fff; margin-right: 8px; }
  .check { margin: 0 0 6px; padding: 3px 0 3px 10px; border-left: 3px solid #dde5ea; }
  .check.ok { border-left-color: #087967; }
  .check strong { font-weight: 700; }
  .basis { border-left: 3px solid #e6f6f1; padding-left: 10px; margin: 8px 0; }
  ul { margin: 6px 0; padding-left: 20px; }
  li { margin: 3px 0; }
  .sql { margin: 10px 0; }
</style>
</head>
<body>
  <h1>数值审计报告</h1>
  <p class="sub">${esc(title)}</p>
  <p class="meta">${esc(SOURCE_LABEL[record.source] ?? record.source)} · 生成于 ${esc(new Date(bundle.generatedAt).toLocaleString())} · 共 ${audits.length} 个数值</p>

  ${auditHtml}

  <h2>风险点 · ${risks.length}</h2>
  ${riskHtml}

  <h2>数据源</h2>
  <ul>${datasourceHtml}</ul>

  <h2>SQL 库</h2>
  ${sqlHtml}

  <h2>一致性核对 · ${passed}/${total}</h2>
  ${checkHtml}

  <h2>局限说明</h2>
  ${limitHtml}

  <h2>未审计数值 · ${gaps.length}</h2>
  ${gapHtml}
</body>
</html>`;

  const blob = new Blob(['\ufeff' + html], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName(title) + '.doc';
  // 部分浏览器（尤其 Safari）对未挂载到 DOM 的 <a> 不触发下载，先挂到 body 再点。
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
