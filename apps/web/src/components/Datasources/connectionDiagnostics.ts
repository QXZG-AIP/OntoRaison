/**
 * Localizes the API's connection-failure diagnosis.
 *
 * The API answers with a stable `code` plus an English sentence and one
 * recovery action. The web layer turns that into the reader's language and
 * keeps the raw driver output behind a disclosure, so a non-technical reader
 * sees "could not connect — ask your IT team to confirm the host and port"
 * instead of a socket error.
 */

export type ConnectionFailureCode =
  | 'CONN_REFUSED'
  | 'AUTH_FAILED'
  | 'PERMISSION_DENIED'
  | 'HOST_UNREACHABLE'
  | 'TIMEOUT'
  | 'TLS_ERROR'
  | 'DATABASE_NOT_FOUND'
  | 'UNKNOWN';

const MESSAGE_KEYS: Record<ConnectionFailureCode, string> = {
  CONN_REFUSED: 'com_ui_datasource_diag_conn_refused_message',
  AUTH_FAILED: 'com_ui_datasource_diag_auth_failed_message',
  PERMISSION_DENIED: 'com_ui_datasource_diag_permission_denied_message',
  HOST_UNREACHABLE: 'com_ui_datasource_diag_host_unreachable_message',
  TIMEOUT: 'com_ui_datasource_diag_timeout_message',
  TLS_ERROR: 'com_ui_datasource_diag_tls_error_message',
  DATABASE_NOT_FOUND: 'com_ui_datasource_diag_database_not_found_message',
  UNKNOWN: 'com_ui_datasource_diag_unknown_message',
};

const ACTION_KEYS: Record<ConnectionFailureCode, string> = {
  CONN_REFUSED: 'com_ui_datasource_diag_conn_refused_action',
  AUTH_FAILED: 'com_ui_datasource_diag_auth_failed_action',
  PERMISSION_DENIED: 'com_ui_datasource_diag_permission_denied_action',
  HOST_UNREACHABLE: 'com_ui_datasource_diag_host_unreachable_action',
  TIMEOUT: 'com_ui_datasource_diag_timeout_action',
  TLS_ERROR: 'com_ui_datasource_diag_tls_error_action',
  DATABASE_NOT_FOUND: 'com_ui_datasource_diag_database_not_found_action',
  UNKNOWN: 'com_ui_datasource_diag_unknown_action',
};

export type ConnectionFailureInput = {
  code?: string;
  message?: string;
  hint?: string;
  detail?: string;
};

export type ConnectionFailureDescription = {
  /** What happened, in the reader's language. */
  message: string;
  /** Exactly one recovery action. */
  action: string;
  /** Raw driver output, shown only behind a disclosure. */
  detail?: string;
};

export function isConnectionFailureCode(value: unknown): value is ConnectionFailureCode {
  return typeof value === 'string' && value in MESSAGE_KEYS;
}

/**
 * Builds the reader-facing text for a failed connection test. Unknown codes
 * fall back to whatever the API sent, so a newer server still renders.
 */
export function describeConnectionFailure(
  input: ConnectionFailureInput,
  localize: (key: string, options?: Record<string, string | number>) => string,
): ConnectionFailureDescription {
  const code = isConnectionFailureCode(input.code) ? input.code : 'UNKNOWN';
  const message = localize(MESSAGE_KEYS[code]);
  const action = localize(ACTION_KEYS[code]);
  const detail = input.detail && input.detail !== message ? input.detail : undefined;
  return { message, action, detail };
}
