import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, isApiError, type GoogleSignInResult } from '@/api';
import { cacheChangesSeen } from '@/cachingClient/query';
import { announceSession, onSessionMessage } from '@/context/tabSync';
import type { Me } from '@/types';

interface AuthValue {
  user: Me | null;
  isLoading: boolean;
  /** Check a Google credential. Starts a session when the account exists; otherwise sign-up continues. */
  signInWithGoogle: (credential: string) => Promise<GoogleSignInResult>;
  logout: () => Promise<void>;
  /** Start a session for a user the API just created or updated, or end it with null. Other tabs follow. */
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

  // Another user's data, or a signed-out user's, must never show. Drop every cached query but `me`, and
  // cancel a `me` still loading: its late answer is about the old session and would bring that user back.
  const dropOldSession = useCallback(() => {
    void client.cancelQueries({ queryKey: ['me'] });
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
  }, [client]);

  const setUser = useCallback(
    (user: Me | null) => {
      dropOldSession();
      client.setQueryData(['me'], user);
      announceSession(user ? { type: 'signed-in', userId: user.id } : { type: 'signed-out' });
    },
    [client, dropOldSession],
  );

  // A sign-in or sign-out in another tab changed the session cookie this tab uses too.
  useEffect(
    () =>
      onSessionMessage((message) => {
        const current = client.getQueryData<Me | null>(['me']);
        if (message.type === 'signed-out') {
          // Even with nobody shown yet: this tab may still be loading who was signed in.
          dropOldSession();
          client.setQueryData(['me'], null);
          if (current) toast('You logged out in another tab');
        } else if (current?.id !== message.userId) {
          // Someone signed in: load who it is. useAccountSwitch then opens their home page.
          dropOldSession();
          void client.invalidateQueries({ queryKey: ['me'] });
        }
      }),
    [client, dropOldSession],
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
