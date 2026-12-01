import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';
import { vi } from 'vitest';

declare global {
  // eslint-disable-next-line no-var
  var jest: typeof vi;
}

// 既有 spec 使用 jest 全局；映射到 vi，使 jest.fn / jest.spyOn 等无需改动 spec。
// jest.mock 已在 vitest.config.ts 的 pre 插件里改写为 vi.mock，以便被提升。
globalThis.jest = vi;

// Cold-start renders under parallel jsdom workers can exceed the 5s default.
configure({ asyncUtilTimeout: 30000 });

// Node 26 exposes an experimental `localStorage` that is unavailable unless
// `--localstorage-file` is passed; it shadows jsdom's implementation. Install a
// deterministic in-memory Storage so draft/layout specs exercise real code.
const memory = new Map<string, string>();
const storage = {
  get length() {
    return memory.size;
  },
  clear() {
    memory.clear();
  },
  getItem(key: string) {
    return memory.has(key) ? (memory.get(key) ?? null) : null;
  },
  key(index: number) {
    return Array.from(memory.keys())[index] ?? null;
  },
  removeItem(key: string) {
    memory.delete(key);
  },
  setItem(key: string, value: string) {
    memory.set(key, String(value));
  },
} as unknown as Storage;

function install(target: object | undefined): void {
  if (!target) {
    return;
  }
  try {
    Object.defineProperty(target, 'localStorage', { configurable: true, value: storage });
  } catch {
    // Some environments expose a non-configurable global; the component guards
    // on `typeof localStorage` and will fall back to in-memory state.
  }
}

install(globalThis);
if (typeof window !== 'undefined' && (window as unknown) !== globalThis) {
  install(window);
}

// Radix Select calls the pointer capture API, which jsdom does not implement.
if (typeof Element !== 'undefined') {
  Element.prototype.hasPointerCapture =
    Element.prototype.hasPointerCapture ?? (() => false);
  Element.prototype.setPointerCapture =
    Element.prototype.setPointerCapture ?? (() => undefined);
  Element.prototype.releasePointerCapture =
    Element.prototype.releasePointerCapture ?? (() => undefined);
  Element.prototype.scrollIntoView =
    Element.prototype.scrollIntoView ?? (() => undefined);
}
