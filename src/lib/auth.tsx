import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, getToken, request, setLicenseStopHandler, setToken, setUnauthorizedHandler, type Single } from './api';
import type { Me } from './types';

type Auth = {
  user: Me | null;
  /** True while the saved token is being checked at start-up. */
  checking: boolean;
  /** Why the user was sent back to the sign-in screen, if it was not their own choice. */
  notice: 'sessionEnded' | 'idle' | null;
  /** Signs out after a long time without use, saying why on the sign-in screen. */
  lock: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Whether the user holds a permission ("engineers.view"); roles may hold "*" or "engineers.*". */
  can: (permission: string) => boolean;
};

const AuthContext = createContext<Auth | null>(null);

export function permits(granted: string[], permission: string): boolean {
  return granted.some((p) => p === '*' || p === permission || (p.endsWith('.*') && permission.startsWith(p.slice(0, -1))));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<Me | null>(null);
  const [checking, setChecking] = useState(() => getToken() !== null);
  const [notice, setNotice] = useState<Auth['notice']>(null);

  const forget = useCallback(() => {
    setToken(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setNotice('sessionEnded');
      forget();
    });
    setLicenseStopHandler(() => {
      setNotice(null);
      forget();
    });
    if (getToken() === null) return;
    api.get<Single<Me>>('/auth/me')
      .then((r) => setUser(r.data))
      .catch(() => forget())
      .finally(() => setChecking(false));
  }, [forget]);

  const value = useMemo<Auth>(() => ({
    user,
    checking,
    notice,
    signIn: async (email, password) => {
      const r = await api.post<Single<{ token: string; user: Me }>>('/auth/login', { email, password, device_name: 'KEU desktop' });
      setToken(r.data.token);
      // Check the new token once before showing the app: if the server does not
      // accept it, say so here instead of bouncing back to this screen.
      try {
        const me = await request<Single<Me>>('GET', '/auth/me', { quiet401: true });
        setNotice(null);
        setUser(me.data);
      } catch (err) {
        setToken(null);
        if (err instanceof ApiError && err.status === 401) throw new ApiError('tokenRejected', 401);
        throw err;
      }
    },
    signOut: async () => {
      try {
        await api.post('/auth/logout');
      } finally {
        forget();
        setNotice(null);
      }
    },
    lock: async () => {
      try {
        await api.post('/auth/logout');
      } catch {
        // Signed out here anyway.
      } finally {
        forget();
        setNotice('idle');
      }
    },
    can: (permission) => (user ? permits(user.permissions, permission) : false),
  }), [user, checking, notice, forget]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth outside AuthProvider');
  return value;
}
