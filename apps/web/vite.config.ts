import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { version } from '../../package.json';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, path.resolve(__dirname, '../..'), '');
  // start 脚本在默认端口被占用时注入这两个变量（只走 process.env，不在 .env 里）。
  const webPort = Number(process.env.DEV_WEB_PORT) || 3091;
  const apiProxyTarget = process.env.DEV_API_PORT
    ? `http://127.0.0.1:${process.env.DEV_API_PORT}`
    : env.API_PROXY_TARGET || 'http://127.0.0.1:3088';

  return {
    plugins: [react()],
    // Discover these before the first lazy scene import. Otherwise Vite can
    // reload the mounted editor while switching views in development.
    optimizeDeps: { include: ['three', 'three/addons/controls/OrbitControls.js'] },
    // Only the standalone platform can be upgraded from the public repository.
    define: { 'import.meta.env.ONTORAISON_VERSION': JSON.stringify(version) },
    resolve: {
      alias: {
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
    server: {
      port: webPort,
      proxy: {
        '/api': {
          target: apiProxyTarget,
          changeOrigin: true,
        },
      },
    },
  };
});
