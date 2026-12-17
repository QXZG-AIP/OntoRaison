import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react';
import {
  ArrowRightLeft,
  BookMarked,
  BookOpen,
  Calculator,
  Circle,
  Clock,
  CopyX,
  Database,
  Filter,
  Hash,
  Lightbulb,
  Link,
  Maximize,
  Minus,
  MousePointerClick,
  Plus,
  Route,
  ShieldCheck,
  Sigma,
  Target,
  type LucideIcon,
} from 'lucide-react';
import type { NumericAudit } from '@ontology/shared';

// 详情面板中与节点头部属性图标一一对应的章节，点击图标后定位到该章节。
export type RevealSection = 'calc' | 'basis' | 'data';

type Props = {
  graph: NumericAudit['graph'];
  /** 当前选中节点；null 表示未选中，此时不显示任何详情。 */
  selected: string | null;
  select: (id: string | null) => void;
  /** 浮在画布右侧的节点详情，仅在选中节点时传入。 */
  overlay?: ReactNode;
  /** 点击节点头部属性图标时，打开详情并定位到对应章节。 */
  reveal?: (id: string, section: RevealSection) => void;
  /** 画布标题栏前部追加的内容（如收起后的总体描述入口）。 */
  toolsExtra?: ReactNode;
};
// 节点卡宽度固定、高度由内容决定；这里只规定最大占位，供画布尺寸与行距估算。
const W = 248,
  FRAME = 122,
  DX = 300,
  DY = 168,
  PAD = 18;

// 节点 title 是一句完整概述，不适合当标题；用受控枚举 kind 映射成简短步骤名。
export const KIND_LABEL: Record<string, string> = {
  'metric-result': '最终结果',
  aggregate: '加总',
  count: '统计数量',
  filter: '筛选',
  window: '时间窗口',
  validation: '核对结果',
  dedup: '去重',
  assumption: '前提假设',
  derived: '换算',
  datasource: '数据源',
  reference: '引用',
  'ontology-count': '本体口径',
  'ontology-source': '本体口径',
};

// 节点头部类型图标：按受控枚举 kind 决定，不依赖节点是否带计算式 / 取数。
const KIND_ICON: Record<string, LucideIcon> = {
  'metric-result': Target,
  aggregate: Sigma,
  count: Hash,
  filter: Filter,
  window: Clock,
  validation: ShieldCheck,
  dedup: CopyX,
  assumption: Lightbulb,
  derived: ArrowRightLeft,
  datasource: Database,
  reference: Link,
  'ontology-count': BookOpen,
  'ontology-source': BookOpen,
};

// 类型图标悬浮说明：把简短步骤名展开成一句业务人也能看懂的说明。
const KIND_DESC: Record<string, string> = {
  'metric-result': '审计目标对应的最终数值结果。',
  aggregate: '把多个数值加总求和。',
  count: '统计满足条件的记录数量。',
  filter: '按条件筛选数据。',
  window: '限定统计的时间范围。',
  validation: '用多种方式核对计算结果。',
  dedup: '去掉重复记录后再统计。',
  assumption: '计算所依赖的前提假设。',
  derived: '在不同单位或口径间换算。',
  datasource: '从业务数据源取数。',
  reference: '引用其它审计或口径。',
  'ontology-count': '基于本体定义的口径计数。',
  'ontology-source': '基于本体定义的口径来源。',
};

// 描述结果边界口径的 kind：这些节点若未接入计算链（无边），应归到结果同列，
// 而不是按 depth 被甩到最右列；其它类型的游离节点仍保持自己的 depth 列。
const RESULT_SCOPE_KINDS = new Set(['window', 'filter', 'assumption']);

type TipTone = 'ok' | 'warn' | 'info';

function layout(graph: Props['graph']) {
  const connected = new Set<string>();
  for (const edge of graph.edges) {
    connected.add(edge.from);
    connected.add(edge.to);
  }
  const rootDepth = graph.nodes.find((n) => n.nodeId === graph.rootNodeId)?.depth ?? 0;

  const groups = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const scopeConstraint = !connected.has(node.nodeId) && RESULT_SCOPE_KINDS.has(node.kind);
    const level = scopeConstraint ? rootDepth : node.depth;
    const group = groups.get(level) ?? [];
    group.push(node.nodeId);
    groups.set(level, group);
  }
  const tallest = Math.max(...Array.from(groups.values(), (group) => group.length));
  const positions = new Map<string, { x: number; y: number }>();
  Array.from(groups.keys())
    .sort((a, b) => a - b)
    .forEach((level, i) => {
      const group = groups.get(level)!;
      group.forEach((id, j) =>
        positions.set(id, {
          x: PAD + DX * i,
          // y 是行槽中心，节点卡按自己的高度上下居中，避免长短标题的卡片高低不齐。
          y: PAD + FRAME / 2 + DY * (j + (tallest - group.length) / 2),
        }),
      );
    });
  return {
    positions,
    width: PAD * 2 + DX * (groups.size - 1) + W,
    height: PAD * 2 + DY * (tallest - 1) + FRAME,
  };
}

export default function Graph({ graph, selected, select, overlay, reveal, toolsExtra }: Props) {
  const { positions, width, height } = useMemo(() => layout(graph), [graph]);
  const view = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number>();
  const [fit, setFit] = useState(1);
  const [panning, setPanning] = useState(false);
  const [tip, setTip] = useState<{
    x: number;
    y: number;
    below: boolean;
    tone: TipTone;
    title: string;
    body?: string;
  }>();
  const dragged = useRef(false);
  const scale = zoom ?? 1;
  useEffect(() => {
    const el = view.current!;
    const update = () => setFit(Math.min(1, el.clientWidth / width, el.clientHeight / height));
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => observer.disconnect();
  }, [width, height]);
  // 鼠标滚轮缩放：以光标为中心缩放，并阻止页面随之滚动。
  useEffect(() => {
    const el = view.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = event.clientX - rect.left;
      const my = event.clientY - rect.top;
      const next = Math.min(2, Math.max(0.3, scale + (event.deltaY < 0 ? 0.1 : -0.1)));
      if (next === scale) return;
      const cx = (el.scrollLeft + mx) / scale;
      const cy = (el.scrollTop + my) / scale;
      setZoom(next);
      el.scrollLeft = cx * next - mx;
      el.scrollTop = cy * next - my;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [scale]);
  useEffect(() => {
    if (!selected) return;
    const point = positions.get(selected);
    const el = view.current;
    if (!point || !el) return;
    // 详情浮层盖住右侧，居中时要扣掉留白宽度，否则选中节点会停在浮层下面。
    const reserved = el.querySelector<HTMLElement>('.ora-gutter')?.offsetWidth ?? 0;
    el.scrollLeft = (point.x + W / 2) * scale - (el.clientWidth - reserved) / 2;
    el.scrollTop = point.y * scale - el.clientHeight / 2;
  }, [positions, selected, scale]);
  function startPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const el = view.current!;
    const start = { x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop };
    let moved = false;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!moved && Math.abs(dx) + Math.abs(dy) > 3) {
        moved = true;
        setPanning(true);
      }
      if (!moved) return;
      el.scrollLeft = start.left - dx;
      el.scrollTop = start.top - dy;
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      setPanning(false);
      dragged.current = moved;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  }
  // 拖拽结束后的 pointerup 仍会触发节点 click，这里拦掉拖拽造成的误点选。
  function suppressClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (dragged.current) {
      event.preventDefault();
      event.stopPropagation();
    }
    dragged.current = false;
  }
  // 图标/徽章的浮动提示：贴在元素上方（贴顶时改放下方）。
  function showTip(el: Element, title: string, body?: string, tone: TipTone = 'info') {
    const rect = el.getBoundingClientRect();
    const half = 130;
    setTip({
      x: Math.min(Math.max(rect.left + rect.width / 2, half), window.innerWidth - half),
      y: rect.top < 96 ? rect.bottom : rect.top,
      below: rect.top < 96,
      tone,
      title,
      body,
    });
  }
  const linked = new Set<string>(selected ? [selected] : []);
  return (
    <section className="ora-graph">
      <div className="ora-line ora-tools">
        <span className="ora-graph-title">
          <Route size={16} />
          <strong>数据来源</strong>
        </span>
        {toolsExtra}
        <span className="ora-node-count">{graph.nodes.length} 个节点</span>
        <span className="ora-guide">
          <MousePointerClick size={13} />
          点击节点查看依据与计算过程
        </span>
        <span className="ora-spacer" />
        <div className="ora-zoom" role="group" aria-label="缩放控制">
          <button
            data-tip="缩小"
            aria-label="缩小"
            onClick={() => setZoom(Math.max(0.3, scale - 0.1))}
          >
            <Minus size={15} />
          </button>
          <span className="ora-zoom-pct">{Math.round(scale * 100)}%</span>
          <button
            data-tip="放大"
            aria-label="放大"
            onClick={() => setZoom(Math.min(2, scale + 0.1))}
          >
            <Plus size={15} />
          </button>
          <button
            className="ora-tip-end"
            data-tip="适应画布"
            aria-label="适应画布"
            onClick={() => setZoom(fit)}
          >
            <Maximize size={15} />
          </button>
        </div>
      </div>
      <div className="ora-stage">
        <div
          className={panning ? 'ora-canvas ora-panning' : 'ora-canvas'}
          ref={view}
          data-overlay={overlay ? 'true' : undefined}
          role="group"
          aria-label="数据来源图"
          onPointerDown={startPan}
          onClickCapture={suppressClick}
        >
          <div className="ora-pane" style={{ width: width * scale, height: height * scale }}>
            <div
              style={{
                width,
                height,
                transform: 'scale(' + scale + ')',
                transformOrigin: '0 0',
                position: 'relative',
              }}
            >
              <svg width={width} height={height} aria-hidden>
                {graph.edges.map(({ from, to, kind }, index) => {
                  const a = positions.get(from)!,
                    b = positions.get(to)!;
                  const active = from === selected || to === selected;
                  if (active) {
                    linked.add(from);
                    linked.add(to);
                  }
                  const x = a.x + W,
                    y = a.y,
                    end = b.y;
                  const mid = (x + b.x) / 2;
                  const path =
                    a.x === b.x
                      ? ['M', x, y, 'C', x + 21, y, x + 21, end, x, end]
                      : ['M', x, y, 'C', mid, y, mid, end, b.x, end];
                  return (
                    <path
                      key={index}
                      d={path.join(' ')}
                      fill="none"
                      stroke={active ? 'var(--accent)' : 'var(--line)'}
                      strokeWidth={active ? 1.7 : 1.2}
                      strokeDasharray={kind === 'related' ? '4 4' : undefined}
                    />
                  );
                })}
              </svg>
              {graph.nodes.map((n) => {
                const point = positions.get(n.nodeId)!;
                const Icon = KIND_ICON[n.kind] ?? Circle;
                return (
                  <button
                    type="button"
                    key={n.nodeId}
                    className="ora-node"
                    data-root={n.nodeId === graph.rootNodeId || undefined}
                    aria-pressed={selected === n.nodeId}
                    onClick={() => select(n.nodeId)}
                    style={{
                      top: point.y,
                      left: point.x,
                      width: W,
                      opacity: !selected || linked.has(n.nodeId) ? 1 : 0.62,
                    }}
                  >
                    <span className="ora-node-head">
                      <Icon
                        size={13}
                        onMouseEnter={(event) =>
                          showTip(event.currentTarget, KIND_LABEL[n.kind] ?? '步骤', KIND_DESC[n.kind])
                        }
                        onMouseLeave={() => setTip(undefined)}
                      />
                      <span className="ora-node-kind">{KIND_LABEL[n.kind] ?? '步骤'}</span>
                      <span className="ora-node-meta">
                        {n.dataFetch && (
                          <Database
                            size={11}
                            onClick={(event) => {
                              event.stopPropagation();
                              reveal?.(n.nodeId, 'data');
                            }}
                            onMouseEnter={(event) =>
                              showTip(
                                event.currentTarget,
                                '有数据取数',
                                '此步骤从数据源读取数据，可查看 SQL 与取数参数。',
                              )
                            }
                            onMouseLeave={() => setTip(undefined)}
                          />
                        )}
                        {n.calculation && (
                          <Calculator
                            size={11}
                            onClick={(event) => {
                              event.stopPropagation();
                              reveal?.(n.nodeId, 'calc');
                            }}
                            onMouseEnter={(event) =>
                              showTip(
                                event.currentTarget,
                                '有计算过程',
                                '此步骤包含计算式，可查看表达式与入参。',
                              )
                            }
                            onMouseLeave={() => setTip(undefined)}
                          />
                        )}
                        {n.ontologyBasis?.length > 0 && (
                          <BookMarked
                            size={11}
                            onClick={(event) => {
                              event.stopPropagation();
                              reveal?.(n.nodeId, 'basis');
                            }}
                            onMouseEnter={(event) =>
                              showTip(
                                event.currentTarget,
                                '有本体依据',
                                `引用 ${n.ontologyBasis.length} 条本体口径，可查看依据详情。`,
                              )
                            }
                            onMouseLeave={() => setTip(undefined)}
                          />
                        )}
                      </span>
                    </span>
                    <b title={n.value.display}>{n.value.display}</b>
                    <span className="ora-node-desc" title={n.title}>
                      {n.title}
                    </span>
                    <span
                      className="ora-node-score"
                      data-ok={n.score === 2}
                      onMouseEnter={(event) =>
                        showTip(
                          event.currentTarget,
                          n.score === 2 ? '有本体依据' : '缺少本体依据',
                          n.scoreReason,
                          n.score === 2 ? 'ok' : 'warn',
                        )
                      }
                      onMouseLeave={() => setTip(undefined)}
                    >
                      {n.score}分
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          {/* 与浮层等宽的可滚动留白：让被浮层盖住的节点能被拖到可点区域。 */}
          {overlay && <div className="ora-gutter" aria-hidden />}
        </div>
        {overlay}
        {tip && (
          <div
            className={tip.below ? 'ora-tip ora-tip-below' : 'ora-tip'}
            data-tone={tip.tone}
            role="tooltip"
            style={{ left: tip.x, top: tip.y }}
          >
            <b>{tip.title}</b>
            {tip.body}
          </div>
        )}
      </div>
    </section>
  );
}
