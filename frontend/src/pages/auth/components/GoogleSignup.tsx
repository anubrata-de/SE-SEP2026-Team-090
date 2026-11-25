import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { CircleAlert } from 'lucide-react';
import type { SignupRequired } from '@/api';
import { GoogleSignInButton } from '@/pages/auth/components/GoogleSignInButton';
import { useGoogleSignIn } from '@/pages/auth/hooks/useGoogleSignIn';
import { PersonAvatar } from '@/components/PersonAvatar';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

/** Step 1 of sign-up: choose the IITM Google account. */
export function GoogleSignupStep({ hint }: { hint: ReactNode }) {
  const google = useGoogleSignIn();
  return (
    <div className="flex flex-col gap-4">
      {google.error && (
        <Alert variant="destructive" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>{google.error}</span>
        </Alert>
      )}
      <GoogleSignInButton text="signup_with" onCredential={google.signIn} busy={google.busy} />
      <p className="text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

/** The Google account a sign-up form is for, with a way to pick another. */
export function SignupIdentity({ signup }: { signup: SignupRequired }) {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-muted px-3 py-2.5">
      <PersonAvatar name={signup.name} src={signup.avatar_url} />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-muted-foreground">Google account</p>
        <p className="truncate font-semibold">{signup.email}</p>
      </div>
      <Button type="button" variant="link" size="sm" onClick={() => navigate(location.pathname, { replace: true, state: null })}>
        Use another
      </Button>
    </div>
  );
}
