import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import {
  clearToken,
  readRefreshToken,
  readToken,
  saveTokenPair,
} from '../auth/token';
import { shouldAttachAccessToken } from './accessToken';
import {
  aolInstantiatePath,
  aolJobPath,
  defaultAolApiBaseFromGatewayEnv,
  defaultOntologyApiBaseFromGatewayEnv,
} from './gatewayBaseUrl';
import { getOntologyRuntime } from '../runtime';

export const api = axios.create({
  baseURL: '/api',
});

type RetryConfig = InternalAxiosRequestConfig & { _retry?: boolean };

let refreshPromise: Promise<string | null> | null = null;

function resolveBaseURL(): string {
  const fromRuntime = getOntologyRuntime().apiBaseUrl;
  if (fromRuntime !== undefined && fromRuntime !== '') {
    return fromRuntime;
  }
  return defaultOntologyApiBaseFromGatewayEnv() ?? '/api';
}

function resolveAccessToken(): string | null {
  const fromHost = getOntologyRuntime().getAccessToken?.();
  if (typeof fromHost === 'string' && fromHost.length > 0) {
    return fromHost;
  }
  return readToken();
}

async function refreshAccessToken(): Promise<string | null> {
  const hostRefresh = getOntologyRuntime().refreshAccessToken;
  if (hostRefresh) {
    const next = await hostRefresh();
    return typeof next === 'string' && next.length > 0 ? next : null;
  }

  const refreshToken = readRefreshToken();
  if (!refreshToken) {
    return null;
  }

  try {
    const response = await axios.post<{ token: string; refreshToken: string }>(
      `${resolveBaseURL()}/auth/refresh`,
      { refreshToken },
    );
    saveTokenPair(response.data.token, response.data.refreshToken);
    return response.data.token;
  } catch {
    clearToken();
    return null;
  }
}

export function refreshSession(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = refreshAccessToken().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

api.interceptors.request.use((config) => {
  config.baseURL = resolveBaseURL();
  const path = config.url ?? '';
  const hostSuppliesToken = typeof getOntologyRuntime().getAccessToken === 'function';
  const token = resolveAccessToken();
  if (token && shouldAttachAccessToken(path, hostSuppliesToken)) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as RetryConfig | undefined;
    const status = error.response?.status;
    const url = original?.url ?? '';

    const isAuthBootstrap =
      url.includes('/auth/login') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/exchange') ||
      url.includes('/auth/logout');

    if (status !== 401 || !original || original._retry || isAuthBootstrap) {
      return Promise.reject(error);
    }

    original._retry = true;
    const nextToken = await refreshSession();
    if (!nextToken) {
      return Promise.reject(error);
    }

    original.headers.Authorization = `Bearer ${nextToken}`;
    return api.request(original);
  },
);

const DEFAULT_AOL_API_BASE_URL = '/api/aol';

/**
 * True only when a host passed `aolApiBaseUrl` or the build set the gateway.
 * The open-source build has no AOL instantiate service, so callers skip it.
 */
export function hasConfiguredAolApiBase(): boolean {
  const fromRuntime = getOntologyRuntime().aolApiBaseUrl;
  if (fromRuntime !== undefined && fromRuntime.trim() !== '') {
    return true;
  }
  return defaultAolApiBaseFromGatewayEnv() !== undefined;
}

function resolveAolBaseURL(): string {
  const fromRuntime = getOntologyRuntime().aolApiBaseUrl;
  if (fromRuntime !== undefined && fromRuntime !== '') {
    return fromRuntime;
  }
  return defaultAolApiBaseFromGatewayEnv() ?? DEFAULT_AOL_API_BASE_URL;
}

export function getResolvedAolApiRoutes(): {
  instantiatePath: string;
  jobPath: (jobId: string) => string;
} {
  const base = resolveAolBaseURL();
  return {
    instantiatePath: aolInstantiatePath(base),
    jobPath: (jobId: string) => aolJobPath(base, jobId),
  };
}

/** Separate instance: the shared `api` client pins baseURL to `apiBaseUrl` (not the AOL prefix). */
export const aolApi = axios.create();

aolApi.interceptors.request.use((config) => {
  config.baseURL = resolveAolBaseURL();
  const token = resolveAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

aolApi.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as RetryConfig | undefined;
    if (error.response?.status !== 401 || !original || original._retry) {
      return Promise.reject(error);
    }

    original._retry = true;
    const nextToken = await refreshSession();
    if (!nextToken) {
      return Promise.reject(error);
    }

    original.headers.Authorization = `Bearer ${nextToken}`;
    return aolApi.request(original);
  },
);
