import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { errorMessage, type SignupRequired } from '@/api';
import { useAuth } from '@/context/AuthProvider';
import { homePath } from '@/routes/guards';

/** Router state that carries a started Google sign-up to /register or /apply. */
export interface SignupState {
  signup: SignupRequired;
}

/** Where a first sign-in fills in the profile for its role. */
export const SIGNUP_PATH: Record<SignupRequired['role'], string> = { STUDENT: '/welcome/student', MENTOR: '/welcome/mentor' };

/** The sign-up in router state, if it is for `role`. It is lost on reload, which restarts at the Google step. */
export function signupFromState(state: unknown, role: SignupRequired['role']): SignupRequired | null {
  const signup = (state as Partial<SignupState> | null)?.signup;
  return signup?.status === 'SIGNUP_REQUIRED' && signup.role === role ? signup : null;
}

/**
 * Handles a Google credential: an existing account goes home (or back to `from`),
 * a new one goes to the sign-up form its email structure maps to.
 */
export function useGoogleSignIn({ from }: { from?: string } = {}) {
  const { signInWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = useCallback(
    async (credential: string) => {
      setBusy(true);
      setError(null);
      try {
        const result = await signInWithGoogle(credential);
        if (result.status === 'LOGGED_IN') {
          const { user } = result;
          toast.success(`Welcome back, ${user.role === 'ADMIN' ? user.name : user.name.split(' ')[0]}`);
          navigate(from && from !== '/login' ? from : homePath(user), { replace: true });
        } else {
          navigate(SIGNUP_PATH[result.role], { state: { signup: result } satisfies SignupState });
        }
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [signInWithGoogle, navigate, from],
  );

  return { signIn, busy, error };
}
