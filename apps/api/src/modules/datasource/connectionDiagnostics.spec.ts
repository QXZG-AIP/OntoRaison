import { describe, expect, it } from 'vitest';
import {
  classifyConnectionFailure,
  readFailureParts,
} from './connectionDiagnostics.js';

describe('readFailureParts', () => {
  it('reads a driver code and message from an Error', () => {
    const error = Object.assign(new Error('password authentication failed'), { code: '28P01' });
    expect(readFailureParts(error)).toEqual({
      code: '28P01',
      message: 'password authentication failed',
    });
  });

  it('accepts a plain string', () => {
    expect(readFailureParts('connect ECONNREFUSED 10.0.0.5:5432')).toEqual({
      message: 'connect ECONNREFUSED 10.0.0.5:5432',
    });
  });

  it('falls back to a stringified value', () => {
    expect(readFailureParts(undefined).message).toBe('undefined');
  });
});

describe('classifyConnectionFailure', () => {
  it('detects a refused connection', () => {
    const diagnosis = classifyConnectionFailure(
      Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' }),
    );
    expect(diagnosis.code).toBe('CONN_REFUSED');
    expect(diagnosis.hint).toContain('host and port');
  });

  it('detects a rejected account from the postgres code', () => {
    const diagnosis = classifyConnectionFailure(
      Object.assign(new Error('password authentication failed for user "app"'), {
        code: '28P01',
      }),
    );
    expect(diagnosis.code).toBe('AUTH_FAILED');
  });

  it('detects a rejected account from the message alone', () => {
    const diagnosis = classifyConnectionFailure(new Error('Access denied for user \'app\''));
    expect(diagnosis.code).toBe('AUTH_FAILED');
  });

  it('detects missing read permission', () => {
    const diagnosis = classifyConnectionFailure(
      Object.assign(new Error('permission denied for table orders'), { code: '42501' }),
    );
    expect(diagnosis.code).toBe('PERMISSION_DENIED');
    expect(diagnosis.hint).toContain('read-only');
  });

  it('detects an unknown database', () => {
    const diagnosis = classifyConnectionFailure(
      Object.assign(new Error('database "sales" does not exist'), { code: '3D000' }),
    );
    expect(diagnosis.code).toBe('DATABASE_NOT_FOUND');
  });

  it('detects an unreachable host', () => {
    const diagnosis = classifyConnectionFailure(
      Object.assign(new Error('getaddrinfo ENOTFOUND db.internal'), { code: 'ENOTFOUND' }),
    );
    expect(diagnosis.code).toBe('HOST_UNREACHABLE');
  });

  it('detects a timeout', () => {
    const diagnosis = classifyConnectionFailure(
      Object.assign(new Error('Connection timeout expired'), { code: 'ETIMEDOUT' }),
    );
    expect(diagnosis.code).toBe('TIMEOUT');
  });

  it('detects a certificate problem', () => {
    const diagnosis = classifyConnectionFailure(
      new Error('self signed certificate in certificate chain'),
    );
    expect(diagnosis.code).toBe('TLS_ERROR');
  });

  it('falls back to UNKNOWN with one recovery action', () => {
    const diagnosis = classifyConnectionFailure(new Error('something odd happened'));
    expect(diagnosis.code).toBe('UNKNOWN');
    expect(diagnosis.hint).toContain('test again');
  });

  it('always returns exactly one hint', () => {
    const samples = [
      new Error('connect ECONNREFUSED 127.0.0.1:5432'),
      new Error('authentication failed'),
      new Error('permission denied'),
      new Error('boom'),
    ];
    for (const sample of samples) {
      const diagnosis = classifyConnectionFailure(sample);
      expect(diagnosis.message.length).toBeGreaterThan(0);
      expect(diagnosis.hint.split('.').filter(Boolean)).toHaveLength(1);
    }
  });
});
