import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

/**
 * Library build for host apps (host Workbench).
 * Resolves package-local `~/` and LibreChat shims at build time so consumers
 * never see source aliases.
 */
export default defineConfig({
  plugins: [react()],
  css: {
    postcss: {
      plugins: [
        tailwindcss({ config: path.resolve(__dirname, 'tailwind.lib.config.js') }),
        autoprefixer(),
      ],
    },
  },
  // Avoid bare `global` / Node identifiers so host apps need fewer polyfills.
  define: {
    global: 'globalThis',
  },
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
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    // Single stylesheet for hosts to import (`@ontology/web/style.css`).
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(__dirname, 'src/index.ts'),
      formats: ['es'],
      fileName: 'index',
    },
    rollupOptions: {
      external: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'react-dom/client',
        'react-router-dom',
        '@tanstack/react-query',
        '@monaco-editor/react',
        'monaco-editor',
      ],
      output: {
        inlineDynamicImports: false,
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
