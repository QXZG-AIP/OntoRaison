import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: path.resolve(__dirname),
  test: {
    name: 'validator',
    globals: true,
    environment: 'node',
    include: ['tests/**/*.spec.ts'],
    // CI 容器内 fixture 解析明显慢于开发机；60s 仍能抓真实挂起。
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
