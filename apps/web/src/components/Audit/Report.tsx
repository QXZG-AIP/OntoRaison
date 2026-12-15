import { useRef, useState } from 'react';
import { BookOpen, ChevronRight, Info, ListChecks } from 'lucide-react';
import type { NumericAudit, SavedAudit } from '@ontology/shared';
import Graph from './Graph';

function Trace({
  record,
  audit,
  switchTo,
}: {
  record: SavedAudit;
  audit: NumericAudit;
  switchTo: (id: string) => void;
}) {
  const [selection, select] = useState(audit.graph.rootNodeId);
  const inspector = useRef<HTMLElement>(null);
  function inspect(id: string) {
    select(id);
    const panel = inspector.current;
    const canvas = panel?.previousElementSibling;
    if (
      panel &&
      canvas &&
      panel.getBoundingClientRect().top >= canvas.getBoundingClientRect().bottom
    ) {
      panel.scrollIntoView?.({ block: 'nearest' });
    }
  }
  const node = audit.graph.nodes.find((n) => n.nodeId === selection)!;
  const { confidence, graph } = audit;
  const { calculation, dataFetch } = node;
  const { bundle } = record;
  const source = bundle.datasources.find((d) => d.datasourceId === dataFetch?.datasourceId);
  const query = bundle.sqlLibrary.find((q) => q.sqlId === dataFetch?.sqlRef);
  const limits = Array.from(new Set([...audit.caveats, ...(bundle.provenance.limitations ?? [])]));
  const gaps = bundle.coverage.notAudited;
  const risks = bundle.weakSpots;
  const { checks, total, passed } = bundle.consistency;
  return (
    <>
      <div className="ora-hero">
        <div>
          <span className="ora-caption">
            {record.source === 'example'
              ? '示例数据'
              : record.source === 'import'
                ? '技能记录'
                : '自动生成'}
          </span>
          <h2>{audit.target.description}</h2>
          <div className="ora-result">{audit.target.value.display}</div>
          <p>{audit.summary}</p>
        </div>
        <div className="ora-score">
          <span>置信度 · {confidence.level}</span>
          <b>{confidence.percent}%</b>
          <div>
            <div style={{ width: confidence.percent + '%' }} />
          </div>
          <small>
            依据评分 {confidence.score} / {confidence.max}
          </small>
        </div>
      </div>
      <details className="ora-notes">
        <summary>
          <Info size={15} />
          {limits.length || risks.length ? '复核提示' : '审计范围'}
          <span>
            {total > passed && total - passed + ' 项未通过 · '}
            {gaps.length ? gaps.length + ' 个未审计数值' : '已追溯 ' + record.count + ' 个数值'}
            {risks.length ? ' · ' + risks.length + ' 个薄弱点' : ''}
          </span>
          <ChevronRight size={15} />
        </summary>
        <div>
          <strong>回答原文</strong>
          <blockquote>{audit.target.answerExcerpt}</blockquote>
          <p>
            每个节点有本体依据计 2 分，缺少依据计 1
            分。置信度反映依据完整度，计算和原始数据仍需复核。
          </p>
          {total > 0 && (
            <>
              <strong>
                一致性检查 · {passed} / {total} 通过
              </strong>
              {checks.map((item, i) => (
                <p key={i}>
                  {item.passed ? '通过' : '未通过'} · {item.name}　{item.detail}
                </p>
              ))}
            </>
          )}
          {risks.map((risk, i) => (
            <div key={i}>
              <strong>
                {risk.severity}风险 · {risk.claim}
              </strong>
              <p>{risk.issue}</p>
              <p>{risk.suggestion}</p>
            </div>
          ))}
          {limits.map((item, i) => (
            <p key={i}>{item}</p>
          ))}
          {gaps.map((item, i) => (
            <p key={i}>
              未审计 {item.number} · {item.reason}
            </p>
          ))}
        </div>
      </details>
      <div className="ora-split">
        <Graph graph={graph} selected={selection} select={inspect} />
        <section ref={inspector} className="ora-detail" aria-label="节点详情">
          <div className="ora-line ora-tools">
            <ListChecks size={16} />
            <strong>节点详情</strong>
            <span className="ora-spacer" />
            <small>{node.score} / 2 分</small>
          </div>
          <div key={selection} className="ora-inspect">
            <h3>
              {node.title} <b>{node.value.display}</b>
            </h3>
            <p>{node.description}</p>
            {calculation && (
              <>
                <h4>计算过程</h4>
                <pre>{calculation.template || calculation.expression}</pre>
                {calculation.expression && calculation.expression !== calculation.template && (
                  <p>{calculation.expression}</p>
                )}
                {calculation.inputs.map((input, i) => (
                  <button
                    key={i}
                    className="ora-line ora-input"
                    onClick={() => select(input.nodeId)}
                  >
                    {input.label}
                    <span className="ora-spacer" />
                    <b>{input.value}</b>
                    <ChevronRight size={14} />
                  </button>
                ))}
                {calculation.note && <p>{calculation.note}</p>}
              </>
            )}
            <h4>取值方法</h4>
            <p>{node.method}</p>
            <h4 className="ora-line">
              <BookOpen size={14} />
              本体依据
            </h4>
            <p>{node.scoreReason}</p>
            {node.ontologyBasis.map((basis, i) => (
              <details key={i} open={i === 0}>
                <summary>{basis.title || basis.ref}</summary>
                <blockquote>{basis.quote}</blockquote>
                <small>
                  {basis.source} · {basis.ref}
                </small>
              </details>
            ))}
            {dataFetch && (
              <>
                <h4>数据来源</h4>
                <p>
                  {source?.name} · {source?.type} {source?.database}
                </p>
                <details>
                  <summary>{query?.name || dataFetch.sqlRef} · SQL</summary>
                  <pre>{query?.sql}</pre>
                  <small>{query?.sqlTextSource}</small>
                  {dataFetch.params.map((param, i) => (
                    <p key={i}>
                      {param.key} = {param.value} · {param.meaning}
                    </p>
                  ))}
                  {dataFetch.rowsRead != null && <p>读取 {dataFetch.rowsRead} 行</p>}
                  {dataFetch.note && <p>{dataFetch.note}</p>}
                </details>
              </>
            )}
            {node.refAuditId && (
              <button className="ora-action" onClick={() => switchTo(node.refAuditId!)}>
                查看关联审计
              </button>
            )}
            {selection !== graph.rootNodeId && (
              <button className="ora-action" onClick={() => select(graph.rootNodeId)}>
                回到结果节点
              </button>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

export default function Report({ record, target }: { record: SavedAudit; target?: string }) {
  const { audits } = record.bundle;
  const [id, switchTo] = useState(
    audits.find((a) => a.target.value.display === target)?.auditId ?? audits[0].auditId,
  );
  const audit = audits.find((a) => a.auditId === id)!;
  return (
    <div className="ora-report">
      {audits.length > 1 && (
        <nav aria-label="切换审计数值" className="ora-line ora-tabs">
          {audits.map((a) => (
            <button
              key={a.auditId}
              aria-pressed={a.auditId === id}
              onClick={() => switchTo(a.auditId)}
            >
              {a.target.value.display} · {a.target.description}
            </button>
          ))}
        </nav>
      )}
      <Trace key={id} record={record} audit={audit} switchTo={switchTo} />
    </div>
  );
}
