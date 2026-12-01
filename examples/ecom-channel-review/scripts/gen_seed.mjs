import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDataset } from './dataset.mjs';
import { toSql } from './sql.mjs';

const target = fileURLToPath(new URL('../sql/seed.sql', import.meta.url));
const sql = toSql(buildDataset());

if (process.argv.includes('--check')) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (current !== sql) {
    console.error('✗ sql/seed.sql 与生成结果不一致，请运行 node scripts/gen_seed.mjs');
    process.exit(1);
  }
  console.log('✓ sql/seed.sql 已是最新');
} else {
  fs.writeFileSync(target, sql);
  console.log(`✓ 已写入 ${path.relative(process.cwd(), target)}`);
}
