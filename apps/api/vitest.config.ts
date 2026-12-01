import path from 'node:path';
import { defineConfig } from 'vitest/config';

// api 的 spec 走 node 环境；不使用 jsdom。
// 注意：api spec 经 src/modules/ontology/validate.ts 依赖 @ontology/shared 的运行期值，
// 该包通过 node_modules 符号链接解析到 packages/shared/dist，故 test:api 需先 build:shared。
export default defineConfig({
  root: path.resolve(__dirname),
  test: {
    name: 'api',
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    // CI 容器内 sqlite/首次解析明显慢于开发机；30s 仍能抓真实死循环。
    testTimeout: 30000,
    hookTimeout: 30000,
    // Datasource credentials always encrypt at rest. Any spec that writes a
    // datasource needs a key; the specs that assert a missing/invalid key
    // clear this variable themselves.
    env: { DATASOURCE_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' },
  },
});
