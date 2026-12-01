import { fileURLToPath } from 'node:url';
import { startPracticeCase } from '../../practice-database.mjs';

await startPracticeCase({
  caseDir: fileURLToPath(new URL('..', import.meta.url)),
  name: 'ecom-channel-review',
  title: '电商渠道复盘',
  legacy: { database: 'ecom_sim', port: 55433 },
});
