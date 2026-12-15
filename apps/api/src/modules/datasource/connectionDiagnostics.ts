/**
 * Turns raw driver failures into a plain sentence plus exactly one recovery
 * action.
 *
 * A non-technical reader sees "connect ECONNREFUSED 10.0.0.5:5432" as noise
 * and has no idea whether the address, the account or the firewall is at
 * fault. The API keeps its English contract, but the classification below is
 * stable enough for the web layer to localize per code.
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

export type ConnectionDiagnosis = {
  /** Stable machine-readable reason. The web layer localizes by this code. */
  code: ConnectionFailureCode;
  /** One sentence: what happened, in plain language. */
  message: string;
  /** Exactly one recovery action. */
  hint: string;
};

type FailureParts = {
  code?: string;
  message: string;
};

/** Reads the driver code and message out of whatever the driver threw. */
export function readFailureParts(error: unknown): FailureParts {
  if (typeof error === 'string') {
    return { message: error };
  }
  if (error && typeof error === 'object') {
    const record = error as { code?: unknown; errno?: unknown; message?: unknown };
    const rawCode =
      typeof record.code === 'string' || typeof record.code === 'number'
        ? String(record.code)
        : typeof record.errno === 'string'
          ? record.errno
          : undefined;
    const message =
      typeof record.message === 'string' && record.message.trim() !== ''
        ? record.message
        : String(error);
    return { code: rawCode, message };
  }
  return { message: String(error) };
}

function matches(message: string, pattern: RegExp): boolean {
  return pattern.test(message);
}

/**
 * Classifies a connection failure. Order matters: authentication and
 * permission errors are reported before the transport errors, because a
 * refused socket after a bad login is still an authentication problem.
 */
export function classifyConnectionFailure(error: unknown): ConnectionDiagnosis {
  const { code, message } = readFailureParts(error);
  const text = message.toLowerCase();

  if (
    code === '28P01' ||
    code === '28000' ||
    code === 'ER_ACCESS_DENIED_ERROR' ||
    code === '18' ||
    matches(text, /authentication fail|password authentication fail|access denied for user|login failed|authenticationfailed|wrong password|invalid credentials/)
  ) {
    return {
      code: 'AUTH_FAILED',
      message: 'The database rejected this account or password.',
      hint: 'Ask your IT team to confirm the account name and password.',
    };
  }

  if (
    code === '42501' ||
    code === '42000' ||
    code === 'ER_TABLEACCESS_DENIED_ERROR' ||
    code === 'ER_DBACCESS_DENIED_ERROR' ||
    matches(text, /permission denied|insufficient privilege|not authorized|must be owner|has no privilege|access to .* denied/)
  ) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'The account connected, but it may not read this database.',
      hint: 'Ask your IT team to grant read-only access to this account.',
    };
  }

  if (
    code === '3D000' ||
    code === 'ER_BAD_DB_ERROR' ||
    code === '4' ||
    matches(text, /database .* does not exist|unknown database|database .* not found|db does not exist/)
  ) {
    return {
      code: 'DATABASE_NOT_FOUND',
      message: 'The database name was not found on that server.',
      hint: 'Check the database name with your IT team.',
    };
  }

  if (
    matches(text, /self.signed|certificate|ssl|tls|unable to verify/)
  ) {
    return {
      code: 'TLS_ERROR',
      message: 'The secure connection to the database could not be established.',
      hint: 'Ask your IT team for the correct connection settings.',
    };
  }

  if (
    code === 'ETIMEDOUT' ||
    code === 'PROTOCOL_CONNECTION_TIMEOUT' ||
    matches(text, /timed out|timeout|timeout exceeded/)
  ) {
    return {
      code: 'TIMEOUT',
      message: 'The database did not answer in time.',
      hint: 'Check the network or ask your IT team whether the server is reachable.',
    };
  }

  if (code === 'ECONNREFUSED' || matches(text, /connection refused|econnrefused/)) {
    return {
      code: 'CONN_REFUSED',
      message: 'The database refused the connection.',
      hint: 'Check the host and port with your IT team, then test again.',
    };
  }

  if (
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'ECONNRESET' ||
    matches(text, /getaddrinfo|no such host|host unknown|network is unreachable|connection reset/)
  ) {
    return {
      code: 'HOST_UNREACHABLE',
      message: 'This machine could not reach the database server.',
      hint: 'Check the host name and make sure your network can reach it.',
    };
  }

  return {
    code: 'UNKNOWN',
    message: 'The connection test failed.',
    hint: 'Check the connection settings, then test again.',
  };
}
