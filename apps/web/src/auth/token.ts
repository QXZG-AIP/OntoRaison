const ACCESS_KEY = 'ontology_platform_token';
const REFRESH_KEY = 'ontology_platform_refresh_token';
/** Survives React Strict Mode remount after hash is cleared. */
const PENDING_HOST_KEY = 'ontology_platform_pending_host_token';

export function saveToken(token: string): void {
  sessionStorage.setItem(ACCESS_KEY, token);
}

export function readToken(): string | null {
  return sessionStorage.getItem(ACCESS_KEY);
}

export function saveRefreshToken(token: string): void {
  sessionStorage.setItem(REFRESH_KEY, token);
}

export function readRefreshToken(): string | null {
  return sessionStorage.getItem(REFRESH_KEY);
}

export function clearToken(): void {
  sessionStorage.removeItem(ACCESS_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
}

export function saveTokenPair(token: string, refreshToken: string): void {
  saveToken(token);
  saveRefreshToken(refreshToken);
  clearPendingHostToken();
}

export function readPendingHostToken(): string | null {
  return sessionStorage.getItem(PENDING_HOST_KEY);
}

export function clearPendingHostToken(): void {
  sessionStorage.removeItem(PENDING_HOST_KEY);
}

/**
 * Accept token from host app redirect: /#token=... or /?token=...
 * Immediately parks the token in sessionStorage so a Strict Mode remount
 * (which re-runs effects after the hash is stripped) can still exchange it.
 */
export function captureTokenFromUrl(): string | null {
  const hash = window.location.hash.replace(/^#/, '');
  const hashParams = new URLSearchParams(hash);
  const queryParams = new URLSearchParams(window.location.search);
  const token = hashParams.get('token') || queryParams.get('token');
  if (!token) {
    return readPendingHostToken();
  }
  sessionStorage.setItem(PENDING_HOST_KEY, token);
  window.history.replaceState({}, '', window.location.pathname + window.location.search);
  return token;
}
