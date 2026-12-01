import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: path.resolve(__dirname),
  test: {
    name: 'shared',
    globals: true,
    environment: 'node',
    include: ['tests/**/*.spec.ts'],
  },
});
