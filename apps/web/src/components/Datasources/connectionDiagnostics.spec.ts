import { describe, expect, it } from 'vitest';
import en from '~/locales/en/translation.json';
import {
  describeConnectionFailure,
  isConnectionFailureCode,
} from './connectionDiagnostics';

const localize = (key: string): string => (en as Record<string, string>)[key] ?? key;

describe('isConnectionFailureCode', () => {
  it('accepts known codes', () => {
    expect(isConnectionFailureCode('CONN_REFUSED')).toBe(true);
    expect(isConnectionFailureCode('AUTH_FAILED')).toBe(true);
  });

  it('rejects unknown codes', () => {
    expect(isConnectionFailureCode('SOMETHING_NEW')).toBe(false);
    expect(isConnectionFailureCode(undefined)).toBe(false);
  });
});

describe('describeConnectionFailure', () => {
  it('localizes a known code into a message and one action', () => {
    const described = describeConnectionFailure(
      { code: 'AUTH_FAILED', detail: 'password authentication failed for user "app"' },
      localize,
    );
    expect(described.message).toBe(en.com_ui_datasource_diag_auth_failed_message);
    expect(described.action).toBe(en.com_ui_datasource_diag_auth_failed_action);
    expect(described.detail).toContain('authentication failed');
  });

  it('falls back to the unknown diagnosis for an unknown code', () => {
    const described = describeConnectionFailure({ code: 'BRAND_NEW', message: 'boom' }, localize);
    expect(described.message).toBe(en.com_ui_datasource_diag_unknown_message);
    expect(described.action).toBe(en.com_ui_datasource_diag_unknown_action);
  });

  it('always returns exactly one action', () => {
    const codes = [
      'CONN_REFUSED',
      'AUTH_FAILED',
      'PERMISSION_DENIED',
      'HOST_UNREACHABLE',
      'TIMEOUT',
      'TLS_ERROR',
      'DATABASE_NOT_FOUND',
      'UNKNOWN',
    ] as const;
    for (const code of codes) {
      const described = describeConnectionFailure({ code }, localize);
      expect(described.message.length).toBeGreaterThan(0);
      expect(described.action.length).toBeGreaterThan(0);
    }
  });

  it('keeps the raw driver output out of the message', () => {
    const described = describeConnectionFailure(
      { code: 'CONN_REFUSED', message: 'connect ECONNREFUSED 10.0.0.5:5432' },
      localize,
    );
    expect(described.message).not.toContain('ECONNREFUSED');
  });
});
