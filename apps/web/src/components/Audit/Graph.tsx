import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Calculator, Database, Maximize, Minus, Plus, Route } from 'lucide-react';
import type { NumericAudit } from '@ontology/shared';

type Props = {
  graph: NumericAudit['graph'];
  selected: string;
  select: (id: string) => void;
};
const W = 156,
  H = 99,
  DX = 208,
  DY = 124,
  PAD = 18;

function layout(graph: Props['graph']) {
  const groups = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const group = groups.get(node.depth) ?? [];
    group.push(node.nodeId);
    groups.set(node.depth, group);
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
          y: PAD + DY * (j + (tallest - group.length) / 2),
        }),
      );
    });
  return {
    positions,
    width: PAD * 2 + DX * (groups.size - 1) + W,
    height: PAD * 2 + DY * (tallest - 1) + H,
  };
}

export default function Graph({ graph, selected, select }: Props) {
  const { positions, width, height } = useMemo(() => layout(graph), [graph]);
  const view = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number>();
  const [fit, setFit] = useState(1);
  const scale = zoom ?? Math.max(0.72, fit);
  useEffect(() => {
    const el = view.current!;
    const update = () => setFit(Math.min(1, el.clientWidth / width, el.clientHeight / height));
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => observer.disconnect();
  }, [width, height]);
  useEffect(() => {
    const point = positions.get(selected)!;
    const el = view.current!;
    el.scrollLeft = (point.x + W / 2) * scale - el.clientWidth / 2;
    el.scrollTop = (point.y + H / 2) * scale - el.clientHeight / 2;
  }, [positions, selected, scale]);
  const linked = new Set<string>([selected]);
  return (
    <section className="ora-graph">
      <div className="ora-line ora-tools">
        <Route size={16} />
        <strong>计算链路</strong>
        <small>{graph.nodes.length} 个节点</small>
        <span className="ora-spacer" />
        <button title="缩小" onClick={() => setZoom(Math.max(0.3, scale - 0.1))}>
          <Minus size={15} />
        </button>
        <small>{Math.round(scale * 100)}%</small>
        <button title="放大" onClick={() => setZoom(Math.min(2, scale + 0.1))}>
          <Plus size={15} />
        </button>
        <button title="适应画布" onClick={() => setZoom(fit)}>
          <Maximize size={15} />
        </button>
      </div>
      <div className="ora-canvas" ref={view} role="group" aria-label="计算依赖图">
        <div
          style={{
            width: width * scale,
            height: height * scale,
            position: 'relative',
            flexShrink: 0,
            margin: 'auto',
            overflow: 'hidden',
          }}
        >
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
                  y = a.y + H / 2,
                  end = b.y + H / 2;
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
              const Icon = n.dataFetch ? Database : n.calculation ? Calculator : BookOpen;
              return (
                <button
                  type="button"
                  key={n.nodeId}
                  className="ora-node"
                  aria-pressed={selected === n.nodeId}
                  onClick={() => select(n.nodeId)}
                  style={{
                    top: point.y,
                    left: point.x,
                    width: W,
                    height: H,
                    opacity: linked.has(n.nodeId) ? 1 : 0.68,
                  }}
                >
                  <span className="ora-line">
                    <Icon size={14} />
                    <span title={n.title}>{n.title}</span>
                  </span>
                  <b title={n.value.display}>{n.value.display}</b>
                  <small>
                    <i className={n.score === 2 ? 'ora-good' : 'ora-warn'} />
                    {n.score === 2 ? '有本体依据' : '待补依据'} · {n.score}/2
                  </small>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <small className="ora-hint">点击节点查看依据与计算过程</small>
    </section>
  );
}
