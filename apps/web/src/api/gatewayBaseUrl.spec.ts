import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  aolInstantiatePath,
  aolJobPath,
  defaultAolApiBaseFromGatewayEnv,
  defaultOntologyApiBaseFromGatewayEnv,
  normalizeGatewayBaseUrl,
  ontologyPlatformApiBaseFromGateway,
  readGatewayBaseUrlFromEnv,
  safeDbHubHttpRootFromGateway,
} from './gatewayBaseUrl';

describe('normalizeGatewayBaseUrl', () => {
  it('returns undefined for empty or whitespace', () => {
    expect(normalizeGatewayBaseUrl(undefined)).toBeUndefined();
    expect(normalizeGatewayBaseUrl(null)).toBeUndefined();
    expect(normalizeGatewayBaseUrl('')).toBeUndefined();
    expect(normalizeGatewayBaseUrl('   ')).toBeUndefined();
  });

  it('strips trailing slashes', () => {
    expect(normalizeGatewayBaseUrl('http://gateway.example.com')).toBe(
      'http://gateway.example.com',
    );
    expect(normalizeGatewayBaseUrl('http://gateway.example.com///')).toBe(
      'http://gateway.example.com',
    );
  });
});

describe('ontologyPlatformApiBaseFromGateway', () => {
  it('appends /ontology-platform/api with no trailing slash on gateway', () => {
    expect(ontologyPlatformApiBaseFromGateway('http://gateway.example.com')).toBe(
      'http://gateway.example.com/ontology-platform/api',
    );
  });
});

describe('safeDbHubHttpRootFromGateway', () => {
  it('appends /safe-db-hub', () => {
    expect(safeDbHubHttpRootFromGateway('http://gateway.example.com')).toBe(
      'http://gateway.example.com/safe-db-hub',
    );
  });

  it('returns BFF default when gateway empty', () => {
    expect(safeDbHubHttpRootFromGateway('')).toBe('/api/aol');
  });
});

describe('aol paths', () => {
  it('always uses safe-db-hub /v1/aol REST paths', () => {
    expect(aolInstantiatePath('/api/aol')).toBe('/v1/aol/instantiate');
    expect(aolInstantiatePath('http://gateway.example.com/safe-db-hub')).toBe('/v1/aol/instantiate');
    expect(aolJobPath('/api/aol', 'j1')).toBe('/v1/aol/jobs/j1');
    expect(aolJobPath('http://gateway.example.com/safe-db-hub', 'a/b')).toBe('/v1/aol/jobs/a%2Fb');
  });
});

describe('VITE_API_GATEWAY_BASE_URL', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_GATEWAY_BASE_URL', 'http://gateway.example.com');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('readGatewayBaseUrlFromEnv returns normalized base', () => {
    expect(readGatewayBaseUrlFromEnv()).toBe('http://gateway.example.com');
  });

  it('defaultOntologyApiBaseFromGatewayEnv matches gateway + /ontology-platform/api', () => {
    expect(defaultOntologyApiBaseFromGatewayEnv()).toBe(
      'http://gateway.example.com/ontology-platform/api',
    );
  });

  it('defaultAolApiBaseFromGatewayEnv uses safe-db-hub root', () => {
    expect(defaultAolApiBaseFromGatewayEnv()).toBe(
      'http://gateway.example.com/safe-db-hub',
    );
  });

  it('concurrent readGatewayBaseUrlFromEnv is stable', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => Promise.resolve(readGatewayBaseUrlFromEnv())),
    );
    expect(new Set(results).size).toBe(1);
    expect(results[0]).toBe('http://gateway.example.com');
  });
});
