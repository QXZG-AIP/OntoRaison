import path from 'node:path';
import { defineConfig } from 'vitest/config';

// 既有 spec 是 Jest 风格；vitest 只提升 vi.mock，
// 故把 jest.mock/jest.unmock 在 transform 前改写为 vi.mock/vi.unmock，
// 使其能被 vitest 自带的 hoistMocks（enforce: 'post'）提升到文件顶部。
function jestMockCompatPlugin() {
  return {
    name: 'ontology-jest-mock-compat',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      if (!/\.(spec|test)\.[cm]?[jt]sx?$/.test(id)) return null;
      if (!code.includes('jest.')) return null;
      const next = code
        .replace(/\bjest\.mock\(/g, 'vi.mock(')
        .replace(/\bjest\.unmock\(/g, 'vi.unmock(');
      return next === code ? null : { code: next, map: null };
    },
  };
}

export default defineConfig({
  root: path.resolve(__dirname),
  plugins: [jestMockCompatPlugin()],
  resolve: {
    alias: {
      // 与 apps/web/vite.config.ts 保持一致
      '~': path.resolve(__dirname, 'src'),
      '@librechat/client': path.resolve(__dirname, 'src/shims/librechat-client.tsx'),
      'librechat-data-provider': path.resolve(__dirname, 'src/shims/data-provider.ts'),
      '@ontology/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
      '@ontology/aol-validator/browser': path.resolve(
        __dirname,
        '../../tools/aol-validator/src/browser.ts',
      ),
      'node:fs': path.resolve(__dirname, 'src/shims/node-fs.ts'),
      'node:path': path.resolve(__dirname, 'src/shims/node-path.ts'),
      'node:url': path.resolve(__dirname, 'src/shims/node-url.ts'),
    },
  },
  test: {
    name: 'web',
    globals: true,
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'http://localhost/' } },
    include: ['src/**/*.spec.{ts,tsx}'],
    // jsdom + React 在 CI 容器里明显慢于开发机；60s 仍能抓真实挂起。
    testTimeout: 60000,
    hookTimeout: 60000,
    setupFiles: [path.resolve(__dirname, 'vitest.setup.ts')],
  },
});
