import { StrictMode, useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useResizableWidth } from './PanelResizer';

const MIN = 208;
const COLLAPSED_WIDTH = 48;

/** 复刻 Workspace 里侧栏的用法：宽度一路跟手，松手停在收起区才落成轨道。 */
function useSidebarHarness() {
  const [collapsed, setCollapsed] = useState(false);
  const resizable = useResizableWidth({
    initial: 288,
    min: MIN,
    max: 480,
    handleEdge: 'right',
    collapse: {
      threshold: MIN,
      collapsedWidth: COLLAPSED_WIDTH,
      collapsed,
      onCollapsedChange: setCollapsed,
    },
  });
  return { ...resizable, collapsed };
}

/** 复刻刷新场景：收起态与展开宽度都从存储恢复。 */
function useRestoredSidebarHarness(initialCollapsed: boolean) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const resizable = useResizableWidth({
    initial: 288,
    min: MIN,
    max: 480,
    handleEdge: 'right',
    storageKey: 'spec_sidebar_width',
    collapse: {
      threshold: MIN,
      collapsedWidth: COLLAPSED_WIDTH,
      collapsed,
      onCollapsedChange: setCollapsed,
    },
  });
  return { ...resizable, collapsed };
}

function beginDrag(result: { current: ReturnType<typeof useSidebarHarness> }, clientX: number) {
  act(() => {
    result.current.startResize({
      button: 0,
      clientX,
      preventDefault: () => undefined,
    } as unknown as Parameters<ReturnType<typeof useSidebarHarness>['startResize']>[0]);
  });
}

function moveTo(clientX: number) {
  act(() => {
    document.dispatchEvent(new MouseEvent('pointermove', { clientX }));
  });
}

function endDrag() {
  act(() => {
    document.dispatchEvent(new MouseEvent('pointerup'));
  });
}

/** 松手定态要等一帧渲染；CI 并行负载下给足余量，避免争用导致未定态。 */
async function flushSettle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
}

async function collapseByDrag(
  result: { current: ReturnType<typeof useSidebarHarness> },
  from: number,
  to: number,
) {
  beginDrag(result, from);
  moveTo(to);
  endDrag();
  await flushSettle();
}

describe('useResizableWidth collapse', () => {
  it('让宽度一路跟着鼠标，鼠标还在画布上时不自己收走', () => {
    const result = renderHook(() => useSidebarHarness()).result;

    beginDrag(result, 400);
    moveTo(360);
    expect(result.current.width).toBe(248);

    // 已经缩到收起区里，但只要还没松手，宽度继续跟手、收起态不许变。
    moveTo(300);
    expect(result.current.width).toBe(188);
    expect(result.current.collapsed).toBe(false);
  });

  it('松手停在收起区里才收起，并落成轨道宽度', async () => {
    const result = renderHook(() => useSidebarHarness()).result;

    beginDrag(result, 400);
    moveTo(300);
    endDrag();

    expect(result.current.collapsed).toBe(true);
    await flushSettle();
    expect(result.current.width).toBe(COLLAPSED_WIDTH);
  });

  it('松手在收起区之上就留在松手的位置，不收起', () => {
    const result = renderHook(() => useSidebarHarness()).result;

    beginDrag(result, 400);
    moveTo(350);
    endDrag();

    expect(result.current.collapsed).toBe(false);
    expect(result.current.width).toBe(238);
  });

  it('从轨道往外拉出收起区时立刻铺开，宽度照样跟手', async () => {
    const result = renderHook(() => useSidebarHarness()).result;

    await collapseByDrag(result, 400, 300);
    expect(result.current.width).toBe(COLLAPSED_WIDTH);

    beginDrag(result, COLLAPSED_WIDTH);
    moveTo(300);

    expect(result.current.collapsed).toBe(false);
    expect(result.current.width).toBe(300);
    endDrag();
    expect(result.current.width).toBe(300);
  });

  it('已收起时往外拉一点点，松手也撑开回收起前的宽度', async () => {
    const result = renderHook(() => useSidebarHarness()).result;

    await collapseByDrag(result, 400, 300);
    expect(result.current.width).toBe(COLLAPSED_WIDTH);

    // 只拉出一点点（还没到阈值），松手照样撑开，不用拉够量。
    beginDrag(result, COLLAPSED_WIDTH);
    moveTo(140);
    expect(result.current.width).toBe(140);
    expect(result.current.collapsed).toBe(true);

    endDrag();
    await flushSettle();
    expect(result.current.collapsed).toBe(false);
    expect(result.current.width).toBe(288);
  });

  it('已收起时没拉动就松手，仍留在轨道', async () => {
    const result = renderHook(() => useSidebarHarness()).result;

    await collapseByDrag(result, 400, 300);

    beginDrag(result, COLLAPSED_WIDTH);
    endDrag();
    await flushSettle();
    expect(result.current.collapsed).toBe(true);
    expect(result.current.width).toBe(COLLAPSED_WIDTH);
  });

  it('键盘收窄到阈值以内收起，再往外走一步就展开回来', async () => {
    const result = renderHook(() => useSidebarHarness()).result;

    act(() => {
      for (let press = 0; press < 6; press += 1) {
        result.current.handleKeyDown({
          key: 'ArrowLeft',
          preventDefault: () => undefined,
        } as unknown as Parameters<ReturnType<typeof useSidebarHarness>['handleKeyDown']>[0]);
      }
    });
    expect(result.current.collapsed).toBe(true);
    await flushSettle();
    expect(result.current.width).toBe(COLLAPSED_WIDTH);

    act(() => {
      result.current.handleKeyDown({
        key: 'ArrowRight',
        preventDefault: () => undefined,
      } as unknown as Parameters<ReturnType<typeof useSidebarHarness>['handleKeyDown']>[0]);
    });
    expect(result.current.collapsed).toBe(false);
    expect(result.current.width).toBeGreaterThanOrEqual(MIN);
  });

  // 回归：刷新后收起态从存储恢复，宽度必须首帧就跟上，不能还停在展开宽度。
  it('收起态是持久化的时候就首帧落到轨道宽度', () => {
    window.localStorage.setItem('spec_sidebar_width', '288');
    const result = renderHook(() => useRestoredSidebarHarness(true), {
      wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
    }).result;

    expect(result.current.collapsed).toBe(true);
    expect(result.current.width).toBe(COLLAPSED_WIDTH);

    // 再展开时回到收起前存储的展开宽度（288 + 键盘一步 16）。
    act(() => {
      result.current.handleKeyDown({
        key: 'ArrowRight',
        preventDefault: () => undefined,
      } as unknown as Parameters<ReturnType<typeof useRestoredSidebarHarness>['handleKeyDown']>[0]);
    });
    expect(result.current.collapsed).toBe(false);
    expect(result.current.width).toBe(288 + 16);

    window.localStorage.removeItem('spec_sidebar_width');
  });
});
