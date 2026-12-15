import type { Graph } from '@antv/x6';
import { VIEWPORT_MAX_ZOOM, VIEWPORT_MIN_ZOOM } from './workspaceViewStore';

type GestureGraph = Pick<Graph, 'zoom' | 'zoomTo' | 'clientToGraph' | 'translateBy'>;

// A wheel event has no device type. Keep a fine, pixel-based scroll classified
// as a trackpad gesture through the larger deltas of a fast swipe.
const SCROLL_GAP_MS = 160;
const WHEEL_STEP_PX = 40;

export function bindCanvasGestures(container: HTMLElement, graph: GestureGraph): () => void {
  let lastTrackpadTime = -Infinity;
  let safariScale: number | null = null;
  let controlDown = false;

  // Pinches set ctrlKey without a keyboard event. Distinguish a physical Ctrl
  // so that even a large first pinch doesn't use the Ctrl+wheel pan shortcut.
  function onKey(event: KeyboardEvent) {
    if (event.key === 'Control') {
      controlDown = event.type === 'keydown';
    }
  }

  function resetGesture() {
    controlDown = false;
    safariScale = null;
    lastTrackpadTime = -Infinity;
  }

  function zoomAt(event: MouseEvent, factor: number) {
    const current = graph.zoom();
    const next = Math.min(VIEWPORT_MAX_ZOOM, Math.max(VIEWPORT_MIN_ZOOM, current * factor));
    if (next !== current) {
      graph.zoomTo(next, { center: graph.clientToGraph(event.clientX, event.clientY) });
    }
  }

  function consume(event: Event) {
    event.preventDefault();
    event.stopPropagation();
  }

  function onWheel(event: WheelEvent) {
    const { deltaMode, deltaX, deltaY, ctrlKey, metaKey, timeStamp } = event;
    if (safariScale !== null) {
      // Some browsers also emit wheel events during a native gesture.
      consume(event);
      return;
    }

    if (ctrlKey && !controlDown && !metaKey && deltaMode === 0 && deltaX === 0) {
      consume(event);
      zoomAt(event, Math.exp(-deltaY / 100));
      return;
    }

    if (!ctrlKey && !metaKey) {
      const trackpad = deltaMode === 0 && (
        deltaX !== 0 ||
        Math.abs(deltaY) < WHEEL_STEP_PX ||
        !Number.isInteger(deltaY) ||
        timeStamp - lastTrackpadTime < SCROLL_GAP_MS
      );
      if (!trackpad) {
        return; // Let X6 zoom by its usual step for a mouse wheel.
      }
      lastTrackpadTime = timeStamp;
    }

    consume(event);
    const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? 100 : 1;
    graph.translateBy(-deltaX * unit, -deltaY * unit);
  }

  // Safari's scale is cumulative since gesturestart, not a per-event factor.
  function onGesture(event: Event) {
    consume(event);
    if (event.type === 'gestureend') {
      safariScale = null;
      return;
    }
    const gesture = event as MouseEvent & { scale: number };
    if (event.type === 'gesturestart') {
      safariScale = 1;
    } else if (safariScale !== null && Number.isFinite(gesture.scale) && gesture.scale > 0) {
      zoomAt(gesture, gesture.scale / safariScale);
      safariScale = gesture.scale;
    }
  }

  const controller = new AbortController();
  const options = { capture: true, passive: false, signal: controller.signal };
  window.addEventListener('keydown', onKey, options);
  window.addEventListener('keyup', onKey, options);
  window.addEventListener('blur', resetGesture, { signal: controller.signal });
  container.addEventListener('wheel', onWheel, options);
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
    container.addEventListener(name, onGesture, options);
  }
  return () => controller.abort();
}
