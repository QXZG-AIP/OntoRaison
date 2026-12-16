import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import cors from 'cors';
import express from 'express';
import { createApiRouter } from './routes.js';
import { isAuthDisabled } from './auth.js';
import { resolveStorageConfig } from './storage/config.js';
import { initStorage } from './storage/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../../.env'), override: true });
dotenv.config({ path: path.resolve(here, '../.env'), override: true });
// Project-scoped launches (dev.mjs --data-dir) point at a project env file. It
// loads last so the project's data paths win over the repo .env above.
const projectEnvFile = process.env.ONTOLOGY_PROJECT_ENV?.trim();
if (projectEnvFile) dotenv.config({ path: projectEnvFile, override: true });

async function main(): Promise<void> {
  // DEV_API_PORT 由 start 脚本在默认端口被占用时注入；.env 里没有这个键，
  // 因此不会被上面的 dotenv override 覆盖，优先级高于 PORT。
  const port = Number(process.env.DEV_API_PORT || process.env.PORT || 3088);
  // Local-only by default: the open-source build has no login and exposes a
  // read-only SQL endpoint, so keep it off the LAN unless the operator opts in.
  const host = process.env.HOST?.trim() || '127.0.0.1';
  const corsOrigin = process.env.CORS_ORIGIN?.trim() || 'http://localhost:3091';

  if (!isAuthDisabled()) {
    if (!process.env.JWT_SECRET?.trim()) {
      throw new Error('JWT_SECRET is required when AUTH_MODE=jwt');
    }
    if (!process.env.JWT_REFRESH_SECRET?.trim()) {
      throw new Error('JWT_REFRESH_SECRET is required when AUTH_MODE=jwt');
    }
  }

  const storage = await initStorage(resolveStorageConfig(process.env));
  console.log(`[ontology-platform] storage ready (${storage.driver})`);

  const app = express();
  app.use(
    cors({
      origin: corsOrigin.split(',').map((item) => item.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '4mb' }));
  app.use(express.text({ type: 'text/csv', limit: '24mb' }));
  app.use(express.raw({ type: 'application/octet-stream', limit: '24mb' }));
  app.use('/api', createApiRouter());

  app.listen(port, host, () => {
    console.log(`[ontology-platform] API listening at http://${host}:${port}`);
  });
}

main().catch((error: unknown) => {
  console.error('[ontology-platform] failed to start', error);
  process.exit(1);
});
