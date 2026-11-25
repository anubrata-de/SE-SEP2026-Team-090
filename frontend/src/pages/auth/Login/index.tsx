import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { CircleAlert, GraduationCap, ShieldCheck, UserRound } from 'lucide-react';
import { DEV_SIGN_IN, USE_MOCKS } from '@/api';
import { GoogleSignInButton } from '@/pages/auth/components/GoogleSignInButton';
import { chooserCredential } from '@/pages/auth/components/MockGoogleButton';
import { useGoogleSignIn } from '@/pages/auth/hooks/useGoogleSignIn';
import { DEMO_ACCOUNTS } from '@/mocks';
import { Spinner } from '@/components/QueryState';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { STUDENT_EMAIL_EXAMPLE } from '@/constants/iitmEmail';
import { useTitle } from '@/hooks/useTitle';
import { AuthLayout } from '@/pages/auth/components/AuthLayout';

const ICONS = { student: GraduationCap, mentor: UserRound, admin: ShieldCheck } as const;

type DemoAccount = (typeof DEMO_ACCOUNTS)[number];

export function LoginPage() {
  useTitle('Log in');
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const google = useGoogleSignIn({ from });
  const [demoKey, setDemoKey] = useState<string | null>(null);

  // Demo shortcuts sign in exactly as the account chooser would (mock mode or the dev sign-in).
  const demo = (account: DemoAccount) => {
    setDemoKey(account.key);
    void google.signIn(chooserCredential({ email: account.email, name: account.name })).finally(() => setDemoKey(null));
  };

  const primary = DEMO_ACCOUNTS.filter((a) => a.key in ICONS);
  const extra = DEMO_ACCOUNTS.filter((a) => !(a.key in ICONS));

  return (
    <AuthLayout>
      <Card className="flex w-full max-w-[440px] flex-col gap-6 rounded-2xl p-6 sm:p-10">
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

        <div className="flex flex-col gap-3">
          <GoogleSignInButton text="signin_with" onCredential={google.signIn} busy={google.busy && demoKey === null} />
          <p className="text-sm text-muted-foreground">
            Students use their roll-number email ({STUDENT_EMAIL_EXAMPLE}); mentors use their name-based IITM email. No
            account yet? Signing in takes you to sign-up.
          </p>
        </div>

        {(USE_MOCKS || DEV_SIGN_IN) && (
          <div className="flex flex-col gap-3 border-t pt-5">
            <p className="text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">Demo: continue as</p>
            <div className="grid grid-cols-3 gap-2">
              {primary.map((account) => {
                const Icon = ICONS[account.key as keyof typeof ICONS];
                return (
                  <Tooltip key={account.key}>
                    <TooltipTrigger asChild>
                      <Button variant="outline" disabled={google.busy} onClick={() => demo(account)} className="px-2">
                        {demoKey === account.key ? <Spinner /> : <Icon />}
                        {account.label}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{account.note}</TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {extra.map((account) => (
                <Button
                  key={account.key}
                  variant="link"
                  size="sm"
                  disabled={google.busy}
                  onClick={() => demo(account)}
                  title={account.note}
                >
                  {account.label}
                </Button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">Each one signs in as that account's Google identity.</p>
          </div>
        )}

        <Separator />
        <div className="flex flex-col gap-2 text-[15px]">
          <p>
            New student?{' '}
            <Link to="/register" className="font-semibold text-primary hover:text-primary-hover">
              Create an account
            </Link>
          </p>
          <p>
            IITM BS graduate?{' '}
            <Link to="/apply" className="font-semibold text-primary hover:text-primary-hover">
              Apply to mentor
            </Link>
          </p>
        </div>
      </Card>
    </AuthLayout>
  );
}
