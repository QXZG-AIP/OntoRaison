import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LOCAL_PORTS_FILE,
  loadRepoEnv,
  readLocalApiBaseUrl,
  resolveBaseUrl,
  resolveConfig,
  resolvePageSize,
  resolveRepoRoot,
  resolveTimeoutSeconds,
} from '../src/config.js';

describe('resolveBaseUrl', () => {
  it('prefers the explicit option and strips trailing slashes', () => {
    expect(
      resolveBaseUrl('http://host:3088/api/', { ONTOLOGY_API_BASE_URL: 'http://env/api' }),
    ).toBe('http://host:3088/api');
  });

  it('falls back to ONTOLOGY_API_BASE_URL', () => {
    expect(resolveBaseUrl(undefined, { ONTOLOGY_API_BASE_URL: ' http://env/api/ ' })).toBe(
      'http://env/api',
    );
  });

  it('derives the API prefix from the gateway base url', () => {
    expect(resolveBaseUrl('', { API_GATEWAY_BASE_URL: 'http://gw:8080/' })).toBe(
      'http://gw:8080/ontology-platform/api',
    );
  });

  it('treats blank values as unset', () => {
    expect(
      resolveBaseUrl('   ', {
        ONTOLOGY_API_BASE_URL: ' ',
        API_GATEWAY_BASE_URL: '\t',
      }),
    ).toBe('http://127.0.0.1:3088/api');
  });

  it('defaults to the local API', () => {
    expect(resolveBaseUrl(undefined, {})).toBe('http://127.0.0.1:3088/api');
  });
});

describe('resolvePageSize', () => {
  it('reads AOL_DB_PAGE_SIZE', () => {
    expect(resolvePageSize({ AOL_DB_PAGE_SIZE: '10' })).toBe(10);
  });

  it('falls back for non-positive and garbage values', () => {
    expect(resolvePageSize({ AOL_DB_PAGE_SIZE: '0' })).toBe(2000);
    expect(resolvePageSize({ AOL_DB_PAGE_SIZE: 'abc' })).toBe(2000);
    expect(resolvePageSize({})).toBe(2000);
  });

  it('clamps to 5000', () => {
    expect(resolvePageSize({ AOL_DB_PAGE_SIZE: '99999' })).toBe(5000);
  });
});

describe('resolveTimeoutSeconds', () => {
  it('reads AOL_DB_TIMEOUT_SECONDS', () => {
    expect(resolveTimeoutSeconds({ AOL_DB_TIMEOUT_SECONDS: '5' })).toBe(5);
  });

  it('clamps to 300 and defaults to 30', () => {
    expect(resolveTimeoutSeconds({ AOL_DB_TIMEOUT_SECONDS: '1000' })).toBe(300);
    expect(resolveTimeoutSeconds({})).toBe(30);
  });
});

describe('resolveConfig', () => {
  it('returns the documented defaults', () => {
    expect(resolveConfig({ env: {} })).toEqual({
      baseUrl: 'http://127.0.0.1:3088/api',
      timeoutMs: 30_000,
      pageSize: 2000,
    });
  });

  it('converts seconds to milliseconds and honors the explicit base url', () => {
    expect(
      resolveConfig({
        apiBaseUrl: 'http://api:3088/api/',
        env: { AOL_DB_TIMEOUT_SECONDS: '7', AOL_DB_PAGE_SIZE: '50' },
      }),
    ).toEqual({ baseUrl: 'http://api:3088/api', timeoutMs: 7000, pageSize: 50 });
  });
});

describe('loadRepoEnv', () => {
  const KEY = 'ONTOLOGY_API_BASE_URL';
  let cleanup: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await cleanup?.();
    cleanup = undefined;
  });

  it('loads the .env found by walking up to the repository root', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aol-db-config-'));
    cleanup = () => rm(root, { recursive: true, force: true });
    await mkdir(path.join(root, 'apps'));
    await writeFile(path.join(root, 'package.json'), '{"name":"fixture"}');
    await writeFile(path.join(root, '.env'), `${KEY}=http://x/api\n`);
    const nested = path.join(root, 'tools', 'aol-db');
    await mkdir(nested, { recursive: true });

    const previous = process.env[KEY];
    try {
      delete process.env[KEY];
      loadRepoEnv(nested);
      expect(process.env[KEY]).toBe('http://x/api');
    } finally {
      if (previous === undefined) {
        delete process.env[KEY];
      } else {
        process.env[KEY] = previous;
      }
    }
  });

  it('uses an explicit fallback root and ignores a non-repo cwd', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aol-db-fallback-'));
    const outside = await mkdtemp(path.join(os.tmpdir(), 'aol-db-outside-'));
    cleanup = async () => {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    };
    await mkdir(path.join(root, 'apps'));
    await writeFile(path.join(root, 'package.json'), '{"name":"fixture"}');
    await writeFile(path.join(root, '.env'), `${KEY}=http://fallback/api\n`);

    const previous = process.env[KEY];
    try {
      delete process.env[KEY];
      loadRepoEnv(outside, { fallbackRepoRoot: root });
      expect(process.env[KEY]).toBe('http://fallback/api');
    } finally {
      if (previous === undefined) delete process.env[KEY];
      else process.env[KEY] = previous;
    }
  });

  it('does not load any .env when fallbackRepoRoot is null', async () => {
    const outside = await mkdtemp(path.join(os.tmpdir(), 'aol-db-outside-'));
    cleanup = () => rm(outside, { recursive: true, force: true });
    const previous = process.env[KEY];
    try {
      process.env[KEY] = 'http://sentinel/api';
      loadRepoEnv(outside, { fallbackRepoRoot: null });
      expect(process.env[KEY]).toBe('http://sentinel/api');
    } finally {
      if (previous === undefined) delete process.env[KEY];
      else process.env[KEY] = previous;
    }
  });

  it('prefers ONTOLOGY_REPO_ROOT, then the module directory', async () => {
    const envRoot = await mkdtemp(path.join(os.tmpdir(), 'aol-db-env-root-'));
    const moduleRoot = await mkdtemp(path.join(os.tmpdir(), 'aol-db-mod-root-'));
    const moduleDir = path.join(moduleRoot, 'tools', 'aol-db', 'src');
    const outside = await mkdtemp(path.join(os.tmpdir(), 'aol-db-outside-'));
    cleanup = async () => {
      await rm(envRoot, { recursive: true, force: true });
      await rm(moduleRoot, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    };
    for (const root of [envRoot, moduleRoot]) {
      await mkdir(path.join(root, 'apps'));
      await writeFile(path.join(root, 'package.json'), '{"name":"fixture"}');
    }
    await mkdir(moduleDir, { recursive: true });

    expect(resolveRepoRoot(outside, { ONTOLOGY_REPO_ROOT: envRoot }, moduleDir)).toBe(envRoot);
    expect(resolveRepoRoot(outside, { ONTOLOGY_REPO_ROOT: outside }, moduleDir)).toBe(moduleRoot);
    expect(resolveRepoRoot(outside, {}, moduleDir, { fallbackRepoRoot: null })).toBeUndefined();
  });

  it('adopts the local dev port from .dev.local.ports when nothing else points at the API', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aol-db-ports-'));
    cleanup = () => rm(root, { recursive: true, force: true });
    await mkdir(path.join(root, 'apps'));
    await writeFile(path.join(root, 'package.json'), '{"name":"fixture"}');
    await writeFile(path.join(root, LOCAL_PORTS_FILE), '{"api":3089,"web":3092}\n');
    const nested = path.join(root, 'tools', 'aol-db');
    await mkdir(nested, { recursive: true });

    const previous = process.env[KEY];
    const previousGateway = process.env.API_GATEWAY_BASE_URL;
    try {
      delete process.env[KEY];
      delete process.env.API_GATEWAY_BASE_URL;
      loadRepoEnv(nested);
      expect(process.env[KEY]).toBe('http://127.0.0.1:3089/api');
    } finally {
      if (previous === undefined) delete process.env[KEY];
      else process.env[KEY] = previous;
      if (previousGateway === undefined) delete process.env.API_GATEWAY_BASE_URL;
      else process.env.API_GATEWAY_BASE_URL = previousGateway;
    }
  });

  it('keeps an explicit gateway target over repo settings and the local dev port', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aol-db-ports-gw-'));
    cleanup = () => rm(root, { recursive: true, force: true });
    await mkdir(path.join(root, 'apps'));
    await writeFile(path.join(root, 'package.json'), '{"name":"fixture"}');
    await writeFile(path.join(root, LOCAL_PORTS_FILE), '{"api":3089,"web":3092}\n');
    await writeFile(path.join(root, '.env'), 'ONTOLOGY_API_BASE_URL=http://other/api\nAPI_GATEWAY_BASE_URL=http://other-gw\n');
    const nested = path.join(root, 'tools', 'aol-db');
    await mkdir(nested, { recursive: true });

    const previous = process.env[KEY];
    try {
      delete process.env[KEY];
      process.env.API_GATEWAY_BASE_URL = 'http://gw:8080';
      loadRepoEnv(nested);
      expect(process.env[KEY]).toBeUndefined();
      expect(resolveConfig().baseUrl).toBe('http://gw:8080/ontology-platform/api');
    } finally {
      delete process.env.API_GATEWAY_BASE_URL;
      if (previous === undefined) delete process.env[KEY];
      else process.env[KEY] = previous;
    }
  });
});

describe('readLocalApiBaseUrl', () => {
  let cleanup: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await cleanup?.();
    cleanup = undefined;
  });

  it('reads the api port from .dev.local.ports', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aol-db-ports-read-'));
    cleanup = () => rm(root, { recursive: true, force: true });
    await writeFile(path.join(root, LOCAL_PORTS_FILE), '{"api":3089,"web":3092}\n');
    expect(readLocalApiBaseUrl(root)).toBe('http://127.0.0.1:3089/api');
  });

  it('returns undefined for a missing, malformed or portless file', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aol-db-ports-bad-'));
    cleanup = () => rm(root, { recursive: true, force: true });
    expect(readLocalApiBaseUrl(root)).toBeUndefined();
    await writeFile(path.join(root, LOCAL_PORTS_FILE), 'not json');
    expect(readLocalApiBaseUrl(root)).toBeUndefined();
    await writeFile(path.join(root, LOCAL_PORTS_FILE), '{"web":3092}');
    expect(readLocalApiBaseUrl(root)).toBeUndefined();
  });
});
