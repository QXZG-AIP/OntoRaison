import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  BookOpen,
  Calculator,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Database,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { AuditNode, NumericAudit, SavedAudit } from '@ontology/shared';
import Graph, { KIND_LABEL, type RevealSection } from './Graph';

const SEVERITY: Record<string, number> = { 高: 3, 中: 2, 低: 1 };
const SQL_SOURCE_LABEL: Record<string, string> = {
  original: '会话导出原文',
  reconstructed: '按本体口径重建',
};

// 轻量 SQL 高亮：只上色关键字与单引号字符串，不引额外依赖；先转义再包 span 防注入。
const SQL_KEYWORDS =
  /\b(SELECT|FROM|WHERE|GROUP\s+BY|ORDER\s+BY|HAVING|JOIN|LEFT\s+JOIN|RIGHT\s+JOIN|INNER\s+JOIN|OUTER\s+JOIN|ON|AS|AND|OR|NOT|NULL|IS|IN|BETWEEN|LIKE|EXISTS|DISTINCT|COUNT|SUM|AVG|MIN|MAX|CAST|CASE|WHEN|THEN|ELSE|END|UNION|ALL|WITH|LIMIT|OFFSET|DESC|ASC|TRUE|FALSE)\b/gi;

function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function highlightSql(sql: string) {
  return sql
    .split(/('[^']*')/g)
    .map((part, i) => {
      if (i % 2 === 1) return '<span class="ora-sql-str">' + escapeHtml(part) + '</span>';
      return escapeHtml(part).replace(
        SQL_KEYWORDS,
        (keyword) => '<span class="ora-sql-kw">' + keyword + '</span>',
      );
    })
    .join('');
}

function NodeDetail({
  record,
  node,
  graph,
  close,
  select,
  focus,
  onAudit,
}: {
  record: SavedAudit;
  node: AuditNode;
  graph: NumericAudit['graph'];
  close: () => void;
  select: (id: string) => void;
  /** 点节点头部属性图标时传入，定位到对应章节；普通点选为 null，从顶部显示。 */
  focus?: RevealSection | null;
  onAudit: (id: string) => void;
}) {
  const { bundle } = record;
  const { calculation, dataFetch } = node;
  const source = bundle.datasources.find((d) => d.datasourceId === dataFetch?.datasourceId);
  const query = bundle.sqlLibrary.find((q) => q.sqlId === dataFetch?.sqlRef);
  const nodeById = new Map(graph.nodes.map((n) => [n.nodeId, n]));
  const inputGroups = calculation
    ? Array.from(
        calculation.inputs.reduce((groups, input) => {
          const kind = nodeById.get(input.nodeId)?.kind ?? 'other';
          const list = groups.get(kind) ?? [];
          list.push(input);
          groups.set(kind, list);
          return groups;
        }, new Map<string, typeof calculation.inputs>()),
      )
    : [];
  const [copied, setCopied] = useState(false);
  const [descOpen, setDescOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [width, setWidth] = useState<number>();
  const asideRef = useRef<HTMLElement>(null);
  const minWidthRef = useRef(0);
  const calcRef = useRef<HTMLElement>(null);
  const basisRef = useRef<HTMLElement>(null);
  const dataRef = useRef<HTMLElement>(null);
  // 未手动拖过时，CSS 默认宽度就是最小宽度；拖过之后据此作为下限，避免“越拉越只能变宽”。
  useLayoutEffect(() => {
    if (width === undefined && asideRef.current) {
      minWidthRef.current = asideRef.current.offsetWidth;
    }
  });
  // 点节点头部属性图标定位到对应章节；普通点选则回到顶部。
  useEffect(() => {
    const body = asideRef.current?.querySelector<HTMLElement>('.ora-pop-body');
    if (!body) return;
    if (focus) {
      const target =
        focus === 'calc' ? calcRef.current : focus === 'basis' ? basisRef.current : dataRef.current;
      if (!target) return;
      const top = target.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
      body.scrollTo({ top: Math.max(0, top - 4), behavior: 'smooth' });
    } else {
      body.scrollTo({ top: 0 });
    }
  }, [focus, node.nodeId]);
  // 拖详情浮层左边缘改宽度：最窄回到默认宽度，最宽留出两侧 12px 边距。
  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const aside = asideRef.current;
    const stage = aside?.parentElement;
    if (!aside || !stage) return;
    const startX = event.clientX;
    const startWidth = aside.offsetWidth;
    const min = minWidthRef.current || startWidth;
    const max = Math.max(min, stage.clientWidth - 24);
    const move = (e: PointerEvent) =>
      setWidth(Math.min(max, Math.max(min, startWidth + startX - e.clientX)));
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  }
  async function copySql(sql: string) {
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* 剪贴板不可用时静默失败 */
    }
  }
  return (
    <aside
      ref={asideRef}
      className="ora-pop"
      style={width ? { width } : undefined}
      aria-label="节点详情"
    >
      <div className="ora-resize" onPointerDown={startResize} aria-hidden />
      <div className="ora-pop-body">
        <div className="ora-line ora-title">
          <h3>{node.title}</h3>
          <span className="ora-badge" data-ok={node.score === 2}>
            {node.score === 2 ? '有本体依据' : '待补依据'}
          </span>
          <button className="ora-close" title="关闭节点详情" onClick={close}>
            <X size={15} />
          </button>
        </div>
        <div className="ora-pop-value">{node.value.display}</div>
        <div className="ora-desc">
          <p className={descOpen ? 'ora-desc-text ora-desc-open' : 'ora-desc-text'}>
            {node.description}
          </p>
          <button
            className="ora-desc-toggle"
            title={descOpen ? '收起' : '展开'}
            aria-expanded={descOpen}
            onClick={() => setDescOpen((open) => !open)}
          >
            {descOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        {calculation && (
          <section className="ora-sec" ref={calcRef}>
            <h4>
              <Calculator size={14} />
              计算过程
            </h4>
            <div className="ora-calc">
              <pre>{calculation.template || calculation.expression}</pre>
              {calculation.expression && calculation.expression !== calculation.template && (
                <button
                  className="ora-calc-toggle ora-tip-end"
                  data-tip={calcOpen ? '收起公式' : '展开公式'}
                  aria-label={calcOpen ? '收起公式' : '展开公式'}
                  aria-expanded={calcOpen}
                  onClick={() => setCalcOpen((open) => !open)}
                >
                  {calcOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              )}
              {calcOpen &&
                calculation.expression &&
                calculation.expression !== calculation.template && (
                  <div className="ora-code">
                    <div className="ora-code-head">
                      <span>计算公式</span>
                    </div>
                    <pre className="ora-code-pre">{calculation.expression}</pre>
                  </div>
                )}
            </div>
            {calculation.inputs.length > 0 && (
              <details className="ora-inputs">
                <summary>上游输入 · {calculation.inputs.length} 项</summary>
                <div className="ora-input-groups">
                  {inputGroups.map(([kind, inputs]) => (
                    <div key={kind} className="ora-input-group">
                      <b>{KIND_LABEL[kind] ?? '输入'}</b>
                      {inputs.map((input, i) => (
                        <button
                          key={i}
                          className="ora-line ora-input"
                          onClick={() => select(input.nodeId)}
                        >
                          {input.label}
                          <span className="ora-spacer" />
                          <span>{input.value}</span>
                          <ChevronRight size={14} />
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </details>
            )}
            {calculation.note && <p>{calculation.note}</p>}
          </section>
        )}

        <section className="ora-sec">
          <h4>取值方法</h4>
          <p>{node.method}</p>
        </section>

        <section className="ora-sec" ref={basisRef}>
          <h4>
            <BookOpen size={14} />
            本体依据
          </h4>
          <p>{node.scoreReason}</p>
          {node.ontologyBasis.map((basis, i) => (
            <details key={i}>
              <summary>{basis.title || basis.ref}</summary>
              <blockquote>{basis.quote}</blockquote>
              <small>
                {basis.source} · {basis.ref}
              </small>
            </details>
          ))}
        </section>

        {dataFetch && (
          <section className="ora-sec" ref={dataRef}>
            <h4>
              <Database size={14} />
              数据来源
            </h4>
            <p>
              {source?.name} · {source?.type} {source?.database}
            </p>
            <details>
              <summary>SQL 与取数明细</summary>
              <div className="ora-code">
                <div className="ora-code-head">
                  <span>{query?.name || dataFetch.sqlRef} · SQL</span>
                  <button
                    title={copied ? '已复制' : '复制 SQL'}
                    aria-label="复制 SQL"
                    onClick={() => query?.sql && copySql(query.sql)}
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>
                <pre
                  className="ora-code-pre"
                  dangerouslySetInnerHTML={{ __html: highlightSql(query?.sql ?? '') }}
                />
                {query?.sqlTextSource && (
                  <div className="ora-code-src">
                    {SQL_SOURCE_LABEL[query.sqlTextSource] ?? query.sqlTextSource}
                    {query.sqlTextSourceNote && ` · ${query.sqlTextSourceNote}`}
                  </div>
                )}
              </div>
              {dataFetch.params.length > 0 && (
                <div className="ora-fetch">
                  <div className="ora-fetch-head">参数</div>
                  {dataFetch.params.map((param, i) => (
                    <div key={i} className="ora-fetch-param">
                      <code>{param.key}</code>
                      <span>=</span>
                      <b>{param.value}</b>
                      {param.meaning && <small>{param.meaning}</small>}
                    </div>
                  ))}
                </div>
              )}
              {(dataFetch.rowsRead != null || dataFetch.note) && (
                <div className="ora-fetch">
                  <div className="ora-fetch-head">验证备注</div>
                  {dataFetch.rowsRead != null && <p>读取 {dataFetch.rowsRead} 行</p>}
                  {dataFetch.note && <p>{dataFetch.note}</p>}
                </div>
              )}
            </details>
          </section>
        )}

        {node.refAuditId && (
          <button className="ora-action" onClick={() => onAudit(node.refAuditId!)}>
            查看相关审计
            <ChevronRight size={14} />
          </button>
        )}
      </div>
    </aside>
  );
}

function Trace({
  record,
  audit,
  onAudit,
}: {
  record: SavedAudit;
  audit: NumericAudit;
  onAudit: (id: string) => void;
}) {
  // 默认不选中任何节点：先让用户看到概述与链路全貌，点击后才浮出详情。
  const [selection, setSelection] = useState<string | null>(null);
  // 详情浮层要定位到的章节；普通点选为 null，从顶部显示。
  const [focus, setFocus] = useState<RevealSection | null>(null);
  const [risksOpen, setRisksOpen] = useState(false);
  // 顶部总体描述框：默认展开，可收起让出纵向空间。
  const [heroOpen, setHeroOpen] = useState(true);
  const [riskTab, setRiskTab] = useState<'risks' | 'checks' | 'gaps'>('risks');
  const node = selection ? audit.graph.nodes.find((n) => n.nodeId === selection) : undefined;
  // 普通点选：打开详情并从顶部开始显示。
  const select = (id: string | null) => {
    setSelection(id);
    setFocus(null);
  };
  // 点节点头部属性图标：打开详情并定位到对应章节。
  const reveal = (id: string, section: RevealSection) => {
    setSelection(id);
    setFocus(section);
  };
  const { confidence, graph } = audit;
  const { bundle } = record;
  const limits = Array.from(new Set([...audit.caveats, ...(bundle.provenance.limitations ?? [])]));
  const gaps = bundle.coverage.notAudited;
  const risks = [...bundle.weakSpots].sort(
    (a, b) => (SEVERITY[b.severity] ?? 0) - (SEVERITY[a.severity] ?? 0),
  );
  const highRisks = risks.filter((risk) => risk.severity === '高').length;
  const { checks, total, passed } = bundle.consistency;
  return (
    <>
      {heroOpen && (
        <div className="ora-hero">
          <div className="ora-hero-main">
            <button
              type="button"
              className="ora-hero-toggle"
              title="收起总体描述"
              onClick={() => setHeroOpen(false)}
            >
              <ChevronUp size={14} />
              总体描述
            </button>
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
          </div>
          {/* 整块置信度就是风险面板的开关：点开出现风险提示，再点收起。 */}
          <button
            type="button"
            className="ora-score"
            aria-label="置信度"
            aria-expanded={risksOpen}
            onClick={() => setRisksOpen((open) => !open)}
          >
            <span className="ora-conf">置信度</span>
            <span className="ora-score-top">
              <b className="ora-pct">{confidence.percent}%</b>
              <span className="ora-level" data-level={confidence.level}>
                {confidence.level}
              </span>
            </span>
            <div className="ora-meter" data-tip={`依据评分 ${confidence.score} / ${confidence.max}`}>
              <div style={{ width: confidence.percent + '%' }} />
            </div>
            {risks.length > 0 && (
              <span className="ora-risk-entry" data-tip="建议修正口径">
                <ShieldAlert size={13} />
                {highRisks > 0 ? `${highRisks} 个高风险点` : `${risks.length} 个风险点`}
                <ChevronRight size={13} />
              </span>
            )}
          </button>
        </div>
      )}

      {/* 风险提示默认不占版面，完全由置信度那一块控制显隐。 */}
      {risksOpen && (
        <section className="ora-risks">
          <div className="ora-risks-head">
            <nav className="ora-tabs" role="tablist" aria-label="风险面板分类">
              <button
                type="button"
                role="tab"
                aria-selected={riskTab === 'risks'}
                className={riskTab === 'risks' ? 'ora-tab ora-tab-on' : 'ora-tab'}
                onClick={() => setRiskTab('risks')}
              >
                风险点{risks.length > 0 && ` · ${risks.length}`}
              </button>
              <span className="ora-tab-sep" aria-hidden="true">|</span>
              <button
                type="button"
                role="tab"
                aria-selected={riskTab === 'checks'}
                className={riskTab === 'checks' ? 'ora-tab ora-tab-on' : 'ora-tab'}
                onClick={() => setRiskTab('checks')}
              >
                一致性核对{total > 0 && ` · ${passed}/${total}`}
              </button>
              <span className="ora-tab-sep" aria-hidden="true">|</span>
              <button
                type="button"
                role="tab"
                aria-selected={riskTab === 'gaps'}
                className={riskTab === 'gaps' ? 'ora-tab ora-tab-on' : 'ora-tab'}
                onClick={() => setRiskTab('gaps')}
              >
                未审计数值{gaps.length > 0 && ` · ${gaps.length}`}
              </button>
            </nav>
          </div>
          <div className="ora-risks-body">

            {riskTab === 'risks' && (
              <div className="ora-tab-panel" role="tabpanel">
                {risks.length > 0 ? (
                  <>
                    <p className="ora-lead">
                      按严重度从强到弱排列：先看风险是什么，再看怎么完善本体 / 修正口径。
                    </p>
                    {risks.map((risk, i) => (
                      <article key={i} className="ora-risk">
                        <strong>
                          <i className="ora-sev" data-level={risk.severity}>
                            {risk.severity}
                          </i>
                          {risk.claim}
                        </strong>
                        <p>
                          <b>风险</b>
                          {risk.issue}
                        </p>
                        <p>
                          <b>建议</b>
                          {risk.suggestion}
                        </p>
                      </article>
                    ))}
                  </>
                ) : (
                  <p className="ora-lead">没有识别到明显风险点。</p>
                )}
              </div>
            )}

            {riskTab === 'checks' && (
              <div className="ora-tab-panel" role="tabpanel">
                <strong>回答原文</strong>
                <blockquote>{audit.target.answerExcerpt}</blockquote>
                <p className="ora-lead">
                  每个节点有本体依据计 2 分，缺少依据计 1
                  分。置信度反映依据完整度，计算和原始数据仍需复核。
                </p>
                {total > 0 && (
                  <>
                    <strong>
                      一致性检查 · {passed} / {total} 通过
                    </strong>
                    {checks.map((item, i) => (
                      <article key={i} className="ora-check" data-ok={item.passed}>
                        <strong>
                          <i className="ora-check-tag" data-ok={item.passed}>
                            {item.passed ? '通过' : '未通过'}
                          </i>
                          {item.name}
                        </strong>
                        <p>{item.detail}</p>
                      </article>
                    ))}
                  </>
                )}
                {limits.length > 0 && (
                  <>
                    <strong>局限说明</strong>
                    <ul className="ora-limits">
                      {limits.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}

            {riskTab === 'gaps' && (
              <div className="ora-tab-panel" role="tabpanel">
                {gaps.length > 0 ? (
                  gaps.map((item, i) => (
                    <article key={i} className="ora-gap">
                      <strong>
                        <i className="ora-gap-tag">未审计</i>
                        {item.number}
                      </strong>
                      <p>{item.reason}</p>
                    </article>
                  ))
                ) : (
                  <p>已追溯 {record.count} 个数值，无未审计项。</p>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      <Graph
        graph={graph}
        selected={selection}
        select={select}
        reveal={reveal}
        toolsExtra={
          heroOpen ? undefined : (
            <button
              type="button"
              className="ora-hero-restore"
              title="展开总体描述"
              onClick={() => setHeroOpen(true)}
            >
              <ChevronDown size={14} />
              打开 总体描述
              <span className="ora-hero-restore-sep" />
              <span className="ora-hero-restore-conf">置信度：{confidence.percent}%</span>
            </button>
          )
        }
        overlay={
          node ? (
            <NodeDetail
              record={record}
              node={node}
              graph={graph}
              close={() => select(null)}
              select={select}
              focus={focus}
              onAudit={onAudit}
            />
          ) : undefined
        }
      />
    </>
  );
}

export default function Report({
  record,
  audit,
  onAudit,
}: {
  record: SavedAudit;
  audit: NumericAudit;
  onAudit: (id: string) => void;
}) {
  return (
    <div className="ora-report">
      <Trace key={audit.auditId} record={record} audit={audit} onAudit={onAudit} />
    </div>
  );
}
