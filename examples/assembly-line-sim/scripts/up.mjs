import { fileURLToPath } from 'node:url';
import { startPracticeCase } from '../../practice-database.mjs';

await startPracticeCase({
  caseDir: fileURLToPath(new URL('..', import.meta.url)),
  name: 'assembly-line-sim',
  title: '装配车间',
  legacy: { database: 'assembly_sim', port: 55432 },
});
