import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { cn } from '~/utils';

/** Keyboard resize step, in pixels. */
const KEY_STEP = 16;

/** 收起后面板的默认宽度，与侧栏轨道 `w-12` 一致。Workspace 复用它当侧栏收起宽度。 */
export const DEFAULT_COLLAPSED_WIDTH = 48;

/** 面板宽度占视口的上限比例，窗口缩小时据此收敛，避免挤占主内容区。 */
const MAX_VIEWPORT_RATIO = 0.6;

/** Width the right-hand inspector starts at, mirroring the previous CSS clamp. */
export function defaultInspectorWidth(): number {
  const viewport = typeof window === 'undefined' ? 0 : window.innerWidth;
  return clampWidth(Math.round(viewport * 0.32), 256, 368);
}

function clampWidth(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function readStoredWidth(
  storageKey: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!storageKey || typeof localStorage === 'undefined') {
    return clampWidth(fallback, min, max);
  }
  const stored = Number(localStorage.getItem(storageKey));
  return clampWidth(Number.isFinite(stored) && stored > 0 ? stored : fallback, min, max);
}

/**
 * 等过一帧渲染再改宽度。拖动时面板是 `transition-none`，得先让这一帧把过渡恢复回来，
 * 下一帧再动宽度才会被 CSS 接住，收起来是滑进去的而不是瞬间消失。
 */
function afterNextPaint(callback: () => void): () => void {
  if (typeof requestAnimationFrame !== 'function') {
    callback();
    return () => undefined;
  }
  let second = 0;
  const first = requestAnimationFrame(() => {
    second = requestAnimationFrame(callback);
  });
  return () => {
    cancelAnimationFrame(first);
    if (second !== 0) {
      cancelAnimationFrame(second);
    }
  };
}

type ResizableWidthOptions = {
  /** Width used before the user has dragged anything. */
  initial: number;
  min: number;
  max: number;
  /** Edge the handle sits on: `right` for a left-hand panel, `left` for a right-hand panel. */
  handleEdge: 'left' | 'right';
  /** When set, the dragged width is remembered across reloads. */
  storageKey?: string;
  /**
   * 可收起的面板。拖动时宽度一路跟着鼠标走，松手才定态：
   * - 从收起态往外拉，只要拉出去了，松手就直接撑开回收起前的宽度（不要求拉够量）；
   * - 往里收，松手停在 `threshold` 及以下才收成 `collapsedWidth` 宽的轨道，否则留在松手的位置。
   * 展开时内容等宽度超过 `threshold` 才铺开，免得在收窄的宽度里被挤；收起则等松手。
   */
  collapse?: {
    /** 收起来判断用：松手时宽度还在这个值及以下（且不是往外拉）就算收起。 */
    threshold: number;
    /** 收起后的实际宽度，也是拖拽的下限。默认 48。 */
    collapsedWidth?: number;
    collapsed: boolean;
    onCollapsedChange: (collapsed: boolean) => void;
  };
};

/** Drag- (or arrow-key-) resizable panel width. */
export function useResizableWidth({
  initial,
  min,
  max,
  handleEdge,
  storageKey,
  collapse,
}: ResizableWidthOptions) {
  const collapseThreshold = collapse?.threshold;
  const collapsedWidth = collapse?.collapsedWidth ?? DEFAULT_COLLAPSED_WIDTH;
  const collapsed = collapse?.collapsed ?? false;
  const onCollapsedChange = collapse?.onCollapsedChange;
  const canCollapse = collapseThreshold != null && onCollapsedChange != null;
  /** 拖拽下限：可收起时允许一路拖到轨道宽度，拖动全程不做跳变。 */
  const dragMin = canCollapse ? Math.min(min, collapsedWidth) : min;
  const maxForViewport = useCallback(() => {
    if (typeof window === 'undefined') {
      return max;
    }
    return Math.max(min, Math.min(max, Math.round(window.innerWidth * MAX_VIEWPORT_RATIO)));
  }, [max, min]);

  // 收起态是持久化的，首帧宽度就得跟它一致；否则刷新后会「内容已收起、宽度仍是展开值」。
  const [width, setWidth] = useState(() =>
    collapsed ? collapsedWidth : readStoredWidth(storageKey, initial, min, maxForViewport()),
  );
  const [resizing, setResizing] = useState(false);
  const widthRef = useRef(width);
  /** 上一次的展开宽度，收起到轨道后再展开就回到这里。 */
  const restoreWidth = useRef(
    collapsed ? readStoredWidth(storageKey, initial, min, maxForViewport()) : width,
  );
  /** 当前收起态。pointerdown 时用它记住这次拖动是不是从轨道往外拉。 */
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  const dragStart = useRef({ x: 0, width: 0, fromCollapsed: false });
  /** 上一次渲染用的收起态，用来分辨收起态是外部切的还是拖动定的。 */
  const previousCollapsed = useRef<boolean | null>(null);
  /** 松手定态要落到的宽度，交给下面的 effect 在下一帧应用。 */
  const settleRef = useRef<number | null>(null);

  const applyWidth = useCallback((value: number) => {
    widthRef.current = value;
    setWidth(value);
  }, []);

  /**
   * 收起态变化、以及松手定态时，把宽度同步到位，交给 CSS 过渡平滑。
   * 拖动过程中一律不插手，免得把跟手的宽度顶回去。
   */
  useEffect(() => {
    const changed = previousCollapsed.current !== collapsed;
    previousCollapsed.current = collapsed;
    if (!canCollapse || resizing) {
      return undefined;
    }
    const settled = settleRef.current;
    settleRef.current = null;
    let target = settled;
    if (target == null && changed) {
      target = collapsed
        ? collapsedWidth
        : clampWidth(restoreWidth.current, min, maxForViewport());
    }
    if (target == null) {
      return undefined;
    }
    const next = target;
    return afterNextPaint(() => applyWidth(next));
  }, [applyWidth, canCollapse, collapsed, collapsedWidth, maxForViewport, min, resizing]);

  const startResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    dragStart.current = {
      x: event.clientX,
      width: widthRef.current,
      fromCollapsed: collapsedRef.current,
    };
    setResizing(true);
  }, []);

  useEffect(() => {
    if (!resizing) {
      return undefined;
    }
    const { body } = document;
    const previousCursor = body.style.cursor;
    const previousSelect = body.style.userSelect;
    body.style.cursor = 'col-resize';
    body.style.userSelect = 'none';

    const handleMove = (event: PointerEvent) => {
      const delta = event.clientX - dragStart.current.x;
      const forward = handleEdge === 'right' ? delta : -delta;
      const next = clampWidth(dragStart.current.width + forward, dragMin, maxForViewport());
      // 宽度一路跟着鼠标走，鼠标还在画布上时面板不会自己收走。
      applyWidth(next);
      if (!canCollapse || next <= collapseThreshold) {
        return;
      }
      restoreWidth.current = next;
      // 拉出收起区就立刻铺开内容：这时面板已经够宽，不会被挤。
      if (collapsed) {
        onCollapsedChange(false);
      }
    };
    // 松手才定态：
    // - 从轨道往外拉过（哪怕只拉出一点点）→ 直接撑开回收起前的宽度，不要求拉够量；
    // - 其余情况停在收起区就落成轨道，否则留在松手的位置。
    const stop = () => {
      setResizing(false);
      if (!canCollapse) {
        return;
      }
      if (dragStart.current.fromCollapsed && widthRef.current > dragStart.current.width) {
        restoreWidth.current = clampWidth(restoreWidth.current, min, maxForViewport());
        settleRef.current = restoreWidth.current;
        if (collapsed) {
          onCollapsedChange(false);
        }
        return;
      }
      if (widthRef.current <= collapseThreshold) {
        settleRef.current = collapsedWidth;
        if (!collapsed) {
          onCollapsedChange(true);
        }
        return;
      }
      if (collapsed) {
        onCollapsedChange(false);
      }
    };

    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', stop);
    document.addEventListener('pointercancel', stop);
    return () => {
      body.style.cursor = previousCursor;
      body.style.userSelect = previousSelect;
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', stop);
      document.removeEventListener('pointercancel', stop);
    };
  }, [
    applyWidth,
    canCollapse,
    collapseThreshold,
    collapsed,
    collapsedWidth,
    dragMin,
    handleEdge,
    maxForViewport,
    min,
    onCollapsedChange,
    resizing,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handleWindowResize = () => {
      applyWidth(clampWidth(widthRef.current, dragMin, maxForViewport()));
    };
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, [applyWidth, dragMin, maxForViewport]);

  useEffect(() => {
    if (!storageKey || resizing || collapsed || typeof localStorage === 'undefined') {
      return;
    }
    localStorage.setItem(storageKey, String(Math.round(width)));
  }, [storageKey, resizing, collapsed, width]);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
        return;
      }
      event.preventDefault();
      const forward = event.key === 'ArrowRight' ? 1 : -1;
      const step = handleEdge === 'right' ? forward : -forward;
      if (canCollapse && collapsed) {
        if (step < 0) {
          return;
        }
        // 已经在轨道上，往外走一步：先回到收起前的宽度再走。
        const next = clampWidth(restoreWidth.current + step * KEY_STEP, min, maxForViewport());
        restoreWidth.current = next;
        applyWidth(next);
        onCollapsedChange(false);
        return;
      }
      const next = clampWidth(widthRef.current + step * KEY_STEP, dragMin, maxForViewport());
      applyWidth(next);
      if (!canCollapse) {
        return;
      }
      if (next > collapseThreshold) {
        restoreWidth.current = next;
        return;
      }
      // 键盘收窄到阈值以内：直接定态收起。
      onCollapsedChange(true);
    },
    [
      applyWidth,
      canCollapse,
      collapseThreshold,
      collapsed,
      dragMin,
      handleEdge,
      maxForViewport,
      min,
      onCollapsedChange,
    ],
  );

  return { width, resizing, startResize, handleKeyDown };
}

type PanelResizerProps = {
  resizing: boolean;
  /** Current panel width, in pixels, surfaced to assistive tech. */
  width: number;
  min: number;
  max: number;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  /** Accessible name for the handle. */
  label: string;
};

/**
 * Seam handle between two panes. It overlays the panes' shared border instead of
 * taking up layout width, and becomes a 2px primary bar on hover, focus or drag.
 */
export function PanelResizer({
  resizing,
  width,
  min,
  max,
  onPointerDown,
  onKeyDown,
  label,
}: PanelResizerProps) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={max}
      title={label}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className="group relative z-10 -mx-0.5 w-1 shrink-0 cursor-col-resize touch-none focus-visible:outline-none"
    >
      <span aria-hidden="true" className="absolute inset-y-0 -left-1 -right-1" />
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-[width,background-color] duration-150',
          'group-hover:w-0.5 group-hover:bg-primary',
          'group-focus-visible:w-0.5 group-focus-visible:bg-primary',
          resizing && 'w-0.5 bg-primary',
        )}
      />
    </div>
  );
}
