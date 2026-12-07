import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs, parseEnv } from 'node:util';

const repo = path.resolve(import.meta.dirname, '..');

function readEnvFile(file) {
  return fs.existsSync(file) ? parseEnv(fs.readFileSync(file, 'utf8')) : {};
}

function datasourceDirectory() {
  const env = {
    ...process.env,
    ...readEnvFile(path.join(repo, '.env')),
    ...readEnvFile(path.join(repo, 'apps/api/.env')),
  };
  return path.resolve(repo, env.SQLITE_DATASOURCE_ROOT?.trim() || 'data/datasources');
}

function apiBase(explicit) {
  const override = explicit ?? process.env.ONTOLOGY_API_BASE_URL?.trim();
  if (override) {
    return override.replace(/\/+$/, '');
  }
  const file = path.join(repo, '.dev.local.ports');
  const port = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).api : 3088;
  return `http://127.0.0.1:${port}/api`;
}

export function seedPracticeDatabase(file, caseDir) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temporary = fs.mkdtempSync(path.join(dir, '.seed-'));
  const next = path.join(temporary, 'database.sqlite');
  try {
    const db = new DatabaseSync(next);
    try {
      const readSql = (name) => fs.readFileSync(path.join(caseDir, 'sql', name), 'utf8');
      db.exec('BEGIN;\n' + readSql('schema.sql') + '\n' + readSql('seed.sql') + '\nCOMMIT;');
    } finally {
      db.close();
    }
    fs.renameSync(next, file);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

export function planRegistration(current, target, legacy) {
  if (!current) return 'create';
  const connection = current.connection ?? {};
  if (current.dbtype === 'sqlite' && connection.database === target.connection.database) {
    return 'reuse';
  }
  if (current.dbtype === 'postgresql' &&
      ['localhost', '127.0.0.1'].includes(connection.host) &&
      String(connection.port) === String(legacy.port) &&
      connection.database === legacy.database &&
      (!connection.schema || connection.schema === legacy.database)) {
    return 'migrate';
  }
  return 'conflict';
}

async function prepareCase({ caseDir, name, title, legacy }, base) {
  const request = async (endpoint, { method = 'GET', body } = {}) => {
    const response = await fetch(base + endpoint, {
      method,
      ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || data.message || `平台请求失败（HTTP ${response.status}）`);
    }
    return data;
  };
  try {
    await request('/health');
  } catch {
    throw new Error(`平台 ${base} 尚未就绪。请先在仓库根运行 start.sh 或 start.bat。`);
  }

  const relativeFile = `examples/${name}.sqlite`;
  const desired = {
    name,
    description: `${title}练习库`,
    dbtype: 'sqlite',
    connection: { database: relativeFile },
  };
  const { datasources } = await request('/datasources');
  const current = datasources.find((item) => item.name === name);
  const action = planRegistration(current, desired, legacy);
  if (action === 'conflict') {
    throw new Error(`平台中已经有名为 ${name} 的其他数据源。请为它改名，再运行练习启动脚本。`);
  }

  const file = path.resolve(datasourceDirectory(), relativeFile);
  seedPracticeDatabase(file, caseDir);
  let id = current?.id;
  if (action === 'create') {
    id = (await request('/datasources', { method: 'POST', body: desired })).datasource.id;
  } else if (action === 'migrate') {
    await request('/datasources/' + encodeURIComponent(id), {
      method: 'PUT', body: { ...desired, description: current.description ?? desired.description },
    });
  }

  const result = await request('/datasources/test', { method: 'POST', body: { id, connection: {} } });
  if (!result.ok) throw new Error(`练习库连接失败：${result.message}`);
  console.log(`✓ SQLite 练习库已就绪 · ${name} · ${relativeFile}`);
}

export async function startPracticeCase(options) {
  try {
    const { values } = parseArgs({
      options: { 'api-base-url': { type: 'string' } },
    });
    const explicit = values['api-base-url']?.trim();
    if (explicit === '') throw new Error('--api-base-url 需要一个非空的 API 地址。');
    await prepareCase(options, apiBase(explicit));
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exitCode = 1;
  }
}
