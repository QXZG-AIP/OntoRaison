import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import axios from 'axios';
import { api, refreshSession } from '../api/client';
import {
  captureTokenFromUrl,
  clearPendingHostToken,
  clearToken,
  readRefreshToken,
  readToken,
  saveToken,
  saveTokenPair,
} from '../auth/token';
import { SystemRoles } from '../shims/data-provider';

type AuthUser = {
  id: string;
  email?: string;
  username?: string;
  role: string;
};

type AuthPairResponse = {
  token: string;
  refreshToken: string;
  user: AuthUser;
};

type AuthContextValue = {
  user: AuthUser | null;
  token: string | undefined;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
};

const AuthContext = createContext<AuthContextValue>({
  user: null,
  token: undefined,
  isLoading: true,
  login: async () => undefined,
  logout: () => undefined,
});

async function fetchMe(): Promise<AuthUser> {
  const response = await api.get<{ user: AuthUser }>('/me');
  return response.data.user;
}

async function exchangeHostToken(hostToken: string): Promise<AuthPairResponse> {
  const response = await axios.post<AuthPairResponse>(
    '/api/auth/exchange',
    {},
    { headers: { Authorization: `Bearer ${hostToken}` } },
  );
  return response.data;
}

/**
 * Prefer exchange (access+refresh). If exchange is unavailable, fall back to
 * using the host-app access JWT directly so redirect still works.
 */
async function establishFromHostToken(hostToken: string): Promise<AuthPairResponse | { token: string; user: AuthUser }> {
  try {
    return await exchangeHostToken(hostToken);
  } catch {
    saveToken(hostToken);
    const user = await fetchMe();
    return { token: hostToken, user };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      try {
        const fromHost = captureTokenFromUrl();
        if (fromHost) {
          const established = await establishFromHostToken(fromHost);
          if (cancelled) {
            return;
          }
          if ('refreshToken' in established) {
            saveTokenPair(established.token, established.refreshToken);
          } else {
            saveToken(established.token);
            clearPendingHostToken();
          }
          setToken(established.token);
          setUser(established.user);
          return;
        }

        const existing = readToken();
        if (!existing) {
          return;
        }

        setToken(existing);
        try {
          const nextUser = await fetchMe();
          if (!cancelled) {
            setUser(nextUser);
          }
          return;
        } catch {
          const refreshed = await refreshSession();
          if (!refreshed || cancelled) {
            clearToken();
            setToken(undefined);
            setUser(null);
            return;
          }
          setToken(refreshed);
          const nextUser = await fetchMe();
          if (!cancelled) {
            setUser(nextUser);
          }
        }
      } catch {
        if (!cancelled) {
          clearPendingHostToken();
          clearToken();
          setToken(undefined);
          setUser(null);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const response = await api.post<AuthPairResponse>('/auth/login', {
      email,
      password,
    });
    saveTokenPair(response.data.token, response.data.refreshToken);
    setToken(response.data.token);
    setUser(response.data.user);
  }, []);

  const logout = useCallback(() => {
    const refreshToken = readRefreshToken();
    if (refreshToken) {
      void axios.post('/api/auth/logout', { refreshToken }).catch(() => undefined);
    }
    clearPendingHostToken();
    clearToken();
    setToken(undefined);
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isLoading,
      login,
      logout,
    }),
    [isLoading, login, logout, token, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext(): AuthContextValue {
  return useContext(AuthContext);
}

export function useIsAdmin(): boolean {
  const { user } = useAuthContext();
  return user?.role === SystemRoles.ADMIN;
}
