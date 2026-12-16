import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { bindCanvasGestures } from './wheelGesture';

function canvas(initialZoom = 1) {
  const container = document.createElement('div');
  const node = document.createElement('div');
  container.append(node);
  const mousewheel = vi.fn();
  container.addEventListener('wheel', mousewheel);
  let zoom = initialZoom;
  const graph = {
    zoom: vi.fn().mockImplementation(() => zoom),
    zoomTo: vi.fn().mockImplementation((next: number) => {
      zoom = next;
    }),
    translateBy: vi.fn(),
    clientToGraph: vi.fn().mockReturnValue({ x: 30, y: 80 }),
  };
  const dispose = bindCanvasGestures(container, graph);
  onTestFinished(dispose);
  const options = { bubbles: true, cancelable: true, clientX: 320, clientY: 140 };
  function wheel(
    input: WheelEventInit & { wheelDeltaY?: number; momentum?: boolean },
    timeStamp = 0,
  ) {
    const event = new WheelEvent('wheel', { ...options, ...input });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    for (const key of ['wheelDeltaY', 'momentum'] as const) {
      if (input[key] !== undefined) Object.defineProperty(event, key, { value: input[key] });
    }
    node.dispatchEvent(event);
    return event;
  }
  function gesture(name: string, scale: number) {
    const event = Object.assign(new MouseEvent(name, options), { scale });
    node.dispatchEvent(event);
    return event;
  }
  return { graph, mousewheel, wheel, gesture, dispose };
}

describe('ontology canvas gestures', () => {
  it('zooms smoothly in both directions around the pointer without scrolling the page or X6', () => {
    const { graph, mousewheel, wheel } = canvas(1.3);
    const event = wheel({ ctrlKey: true, deltaY: -2.5 });
    expect(event.defaultPrevented).toBe(true);
    expect(graph.clientToGraph).toHaveBeenCalledWith(320, 140);
    expect(graph.zoomTo).toHaveBeenCalledWith(1.3 * Math.exp(0.025), { center: { x: 30, y: 80 } });
    wheel({ ctrlKey: true, deltaY: 2.5 });
    expect(graph.zoom()).toBeCloseTo(1.3);
    expect(graph.translateBy).not.toHaveBeenCalled();
    expect(mousewheel).not.toHaveBeenCalled();
  });

  it('clamps pinch zoom and still consumes gestures at the limits', () => {
    const { graph, wheel } = canvas(2.49);
    wheel({ ctrlKey: true, deltaY: -10 });
    expect(graph.zoom()).toBe(2.5);
    expect(wheel({ ctrlKey: true, deltaY: -10 }).defaultPrevented).toBe(true);
    expect(graph.zoomTo).toHaveBeenCalledTimes(1);
    wheel({ ctrlKey: true, deltaY: 300 });
    expect(graph.zoom()).toBe(0.15);
  });

  it('distinguishes a large initial pinch from physically holding Ctrl to pan', () => {
    const { graph, wheel } = canvas();
    wheel({ ctrlKey: true, deltaY: -60 });
    expect(graph.zoom()).toBeCloseTo(Math.exp(0.6));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    wheel({ ctrlKey: true, deltaY: 100 });
    expect(graph.translateBy).toHaveBeenCalledWith(-0, -100);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control' }));
    wheel({ ctrlKey: true, deltaY: 60 });
    expect(graph.zoom()).toBeCloseTo(1);
  });

  it('recovers after missing a Ctrl release or gestureend while switching windows', () => {
    const { graph, wheel, gesture } = canvas();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    gesture('gesturestart', 1);
    window.dispatchEvent(new Event('blur'));
    wheel({ ctrlKey: true, deltaY: -5 });
    expect(graph.zoom()).toBeGreaterThan(1);
  });

  it('pans in both axes and keeps a fast swipe from switching to mouse zoom', () => {
    const { graph, wheel, mousewheel } = canvas();
    wheel({ deltaX: 5, deltaY: -8 });
    expect(graph.translateBy).toHaveBeenLastCalledWith(-5, 8);
    wheel({ deltaY: 100 }, 20);
    expect(graph.translateBy).toHaveBeenLastCalledWith(-0, -100);
    expect(graph.zoomTo).not.toHaveBeenCalled();
    expect(mousewheel).not.toHaveBeenCalled();
    wheel({ deltaY: 100 }, 500);
    expect(mousewheel).toHaveBeenCalledTimes(1);
  });

  it.each([
    { deltaY: 120 },
    { deltaMode: 1, deltaY: -3 },
    { deltaY: -10 },
    { deltaY: 1.25 },
    { deltaY: -50.5 },
    { deltaY: 100.25 },
    { deltaY: 4, wheelDeltaY: -120 },
    { deltaY: -8.5, wheelDeltaY: 120 },
    { deltaY: 40, wheelDeltaY: -120 },
  ])('leaves vertical mouse wheel %o to X6 for zooming', (input) => {
    const { graph, wheel, mousewheel } = canvas();
    expect(wheel(input).defaultPrevented).toBe(false);
    expect(mousewheel).toHaveBeenCalledTimes(1);
    expect(graph.translateBy).not.toHaveBeenCalled();
    expect(graph.zoomTo).not.toHaveBeenCalled();
  });

  it('pans a vertical two-finger swipe through acceleration and momentum', () => {
    const { graph, wheel, mousewheel } = canvas();
    wheel({ deltaY: -3, wheelDeltaY: 9 });
    expect(graph.translateBy).toHaveBeenLastCalledWith(-0, 3);
    wheel({ deltaY: -40, wheelDeltaY: 120 }, 16);
    wheel({ deltaY: -85 }, 32);
    wheel({ deltaY: -5, momentum: true }, 300);
    expect(graph.translateBy).toHaveBeenCalledTimes(4);
    expect(mousewheel).not.toHaveBeenCalled();
  });

  it('lets a mouse notch interrupt a pan without trapping subsequent small wheel steps', () => {
    const { graph, wheel, mousewheel } = canvas();
    wheel({ deltaX: 3, deltaY: 6 });
    wheel({ deltaY: 4.5, wheelDeltaY: -120 }, 30);
    wheel({ deltaY: 4.5 }, 60);
    expect(mousewheel).toHaveBeenCalledTimes(2);
    expect(graph.translateBy).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ metaKey: true, deltaY: -50 }, -0, 50],
    [{ ctrlKey: true, deltaMode: 1, deltaX: 2, deltaY: 3 }, -32, -48],
    [{ metaKey: true, deltaMode: 2, deltaY: 1 }, -0, -100],
  ] as const)('preserves modified mouse wheel panning for %o', (input, dx, dy) => {
    const { graph, wheel } = canvas();
    expect(wheel(input).defaultPrevented).toBe(true);
    expect(graph.translateBy).toHaveBeenCalledWith(dx, dy);
    expect(graph.zoomTo).not.toHaveBeenCalled();
  });

  it('uses cumulative Safari scale only once and resumes wheel handling after gestureend', () => {
    const { graph, wheel, gesture } = canvas();
    expect(gesture('gesturestart', 1).defaultPrevented).toBe(true);
    gesture('gesturechange', 1.2);
    expect(graph.zoom()).toBeCloseTo(1.2);
    wheel({ ctrlKey: true, deltaY: -8 });
    expect(gesture('gesturechange', 1.5).defaultPrevented).toBe(true);
    expect(graph.zoom()).toBeCloseTo(1.5);
    gesture('gesturechange', 0.8);
    expect(graph.zoom()).toBeCloseTo(0.8);
    expect(graph.zoomTo).toHaveBeenCalledTimes(3);
    expect(gesture('gestureend', 0.8).defaultPrevented).toBe(true);
    wheel({ deltaX: 10 });
    expect(graph.translateBy).toHaveBeenCalledWith(-10, -0);
  });

  it('detaches all canvas listeners when the model or view changes', () => {
    const { graph, wheel, gesture, dispose } = canvas();
    dispose();
    expect(wheel({ ctrlKey: true, deltaY: -2 }).defaultPrevented).toBe(false);
    expect(gesture('gesturestart', 1).defaultPrevented).toBe(false);
    expect(gesture('gesturechange', 2).defaultPrevented).toBe(false);
    expect(gesture('gestureend', 2).defaultPrevented).toBe(false);
    expect(graph.zoomTo).not.toHaveBeenCalled();
  });
});
