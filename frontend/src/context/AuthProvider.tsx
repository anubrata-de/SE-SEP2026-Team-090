import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, isApiError, type GoogleSignInResult } from '@/api';
import { cacheChangesSeen } from '@/cachingClient/query';
import type { Me } from '@/types';

interface AuthValue {
  user: Me | null;
  isLoading: boolean;
  /** Check a Google credential. Starts a session when the account exists; otherwise sign-up continues. */
  signInWithGoogle: (credential: string) => Promise<GoogleSignInResult>;
  logout: () => Promise<void>;
  /** Start a session for a user the API just created or updated. */
  setUser: (user: Me | null) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.getMe();
      } catch (error) {
        if (isApiError(error) && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });

  const setUser = useCallback(
    (user: Me | null) => {
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
      client.setQueryData(['me'], user);
    },
    [client],
  );

  const signInWithGoogle = useCallback(
    async (credential: string) => {
      const result = await api.signInWithGoogle({ credential });
      if (result.status === 'LOGGED_IN') setUser(result.user);
      return result;
    },
    [setUser],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      // The caller navigates next: let the guards see there's no user first, or they bounce it.
      await cacheChangesSeen();
    }
  }, [setUser]);

  const value = useMemo<AuthValue>(
    () => ({ user: me.data ?? null, isLoading: me.isPending, signInWithGoogle, logout, setUser }),
    [me.data, me.isPending, signInWithGoogle, logout, setUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

/** The logged-in user, for pages already behind RequireAuth. */
export function useMe(): Me {
  const { user } = useAuth();
  if (!user) throw new Error('useMe called without a logged-in user');
  return user;
}
