import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import type { AuditInput } from '@ontology/shared';
import { InvalidBundle } from './validate.js';

export type Release = {
  name: 'numeric-audit';
  version: string;
  instructions: string;
  digest: string;
};
export type SkillState = {
  status: 'licensed' | 'cached' | 'community' | 'expired' | 'unavailable' | 'invalid';
  skill?: Release;
};
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function verify(data: Release) {
  if (
    data.name !== 'numeric-audit' ||
    typeof data.instructions !== 'string' ||
    data.instructions.length > 64000 ||
    !/^\d+\.\d+\.\d+$/.test(data.version) ||
    sha(data.instructions) !== data.digest
  )
    throw Error('Invalid skill release');
  return data;
}

/** A subscription controls updates. Previously acquired declarative instructions remain usable. */
export async function loadSkill(env = process.env): Promise<SkillState> {
  const server = env.ONTO_AUDIT_SERVICE_URL;
  if (!server) return { status: 'community' };
  if (!URL.canParse(server)) return { status: 'invalid' };
  const url = new URL(server);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  ) {
    return { status: 'invalid' };
  }
  const endpoint = server.replace(/\/+$/, '') + '/v1/skills/numeric-audit';
  const folder =
    env.ONTO_AUDIT_CACHE_DIR ||
    fileURLToPath(new URL('../../../../../data/audit-skills/', import.meta.url));
  const file = join(folder, sha(endpoint) + '.json');
  let local: Release | undefined;
  try {
    local = verify(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    /* empty or damaged cache */
  }
  const fallback = (status: SkillState['status']): SkillState =>
    local ? { status: 'cached', skill: local } : { status };
  const token = env.ONTO_AUDIT_SUBSCRIPTION;
  if (!token) return fallback('community');
  try {
    // No conversation, model key, business data or user cookie goes to distribution.
    const r = await fetch(endpoint, {
      headers: {
        Authorization: 'Bearer ' + token,
        ...(local ? { 'If-None-Match': '"' + local.digest + '"' } : {}),
      },
      redirect: 'error',
      signal: AbortSignal.timeout(4500),
    });
    if (r.status === 304 && local) return { status: 'licensed', skill: local };
    if (r.status === 401 || r.status === 403)
      return fallback((await r.json()).error === 'EXPIRED' ? 'expired' : 'invalid');
    if (!r.ok) return fallback('unavailable');
    const skill = verify(await r.json());
    const tmp = file + '.' + randomUUID();
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(tmp, JSON.stringify(skill), { mode: 0o600 });
    await rename(tmp, file);
    return { status: 'licensed', skill };
  } catch {
    return fallback('unavailable');
  }
}

export function compile(
  input: AuditInput,
  plan: unknown,
  { version, digest }: Release,
): Promise<unknown> {
  const path = fileURLToPath(new URL('../../../audit/compiler.py', import.meta.url));
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.env.NUMERIC_AUDIT_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
      ['-I', '-B', '-X', 'utf8', path],
      {
        timeout: 7000,
        maxBuffer: 3000000,
        env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
      },
      (err, out) => {
        if (err)
          return reject(
            typeof err.code === 'number'
              ? new InvalidBundle('数值追溯未通过校验，请核对原文、计算输入和依据。')
              : err,
          );
        try {
          resolve(JSON.parse(out));
        } catch (e) {
          reject(e);
        }
      },
    );
    child.stdin?.on('error', reject);
    child.stdin?.end(JSON.stringify({ input, plan, version, digest }));
  });
}
