import { CircleAlert } from 'lucide-react';
import { GoogleSignInButton } from '@/pages/auth/components/GoogleSignInButton';
import { useGoogleSignIn } from '@/pages/auth/hooks/useGoogleSignIn';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { STUDENT_EMAIL_EXAMPLE } from '@/constants/iitmEmail';
import { useTitle } from '@/hooks/useTitle';
import { AuthLayout } from '@/pages/auth/components/AuthLayout';
import { FloatingInfo } from '@/pages/auth/components/FloatingInfo';

export function LoginPage() {
  useTitle('Log in');
  const google = useGoogleSignIn();

  // In mock mode and with the dev sign-in, "Sign in with Google" opens the account chooser, which lists the demo people.
  return (
    <AuthLayout align="top">
      <Card className="flex w-full max-w-[440px] flex-col gap-6 rounded-[32px] shadow-neu-xl p-6 sm:p-10">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[28px] font-bold">Log in</h2>
          <p className="text-[15px] text-muted-foreground">Use your IITM Google account.</p>
        </div>

        {google.error && (
          <Alert variant="destructive" role="alert">
            <CircleAlert aria-hidden="true" />
            <span>{google.error}</span>
          </Alert>
        )}

        <GoogleSignInButton text="signin_with" onCredential={google.signIn} busy={google.busy} />
      </Card>
      <FloatingInfo title="Which account to use">
        Students use their roll-number email ({STUDENT_EMAIL_EXAMPLE}); mentors use their IITM alumni email. The first
        time, you'll fill in a short profile for your role; after that, signing in takes you straight in.
      </FloatingInfo>
    </AuthLayout>
  );
}
