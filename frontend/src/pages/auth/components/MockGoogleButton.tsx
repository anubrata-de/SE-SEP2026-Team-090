import { useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { DEV_SIGN_IN } from '@/api';
import { DEMO_ACCOUNTS, mockGoogleCredential, type MockGoogleAccount } from '@/mocks';
import { Field } from '@/components/Field';
import { GoogleLogo } from '@/pages/auth/components/GoogleLogo';
import { PersonAvatar } from '@/components/PersonAvatar';
import { Spinner } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { MENTOR_EMAIL_EXAMPLE, STUDENT_EMAIL_EXAMPLE } from '@/constants/iitmEmail';
import type { GoogleSignInButtonProps } from '@/pages/auth/components/GoogleSignInButton';

/**
 * The credential the account chooser sends: a mock one in mock mode, or the backend's
 * development credential ("dev:<email>:<name>") with DEV_SIGN_IN.
 */
export function chooserCredential(account: MockGoogleAccount): string {
  if (!DEV_SIGN_IN) return mockGoogleCredential(account);
  return account.name ? `dev:${account.email}:${account.name}` : `dev:${account.email}`;
}

const LABEL = {
  signin_with: 'Sign in with Google',
  signup_with: 'Sign up with Google',
  continue_with: 'Continue with Google',
} as const;

export interface MockGoogleButtonProps extends GoogleSignInButtonProps {
  /** Replaces "Sign in with Google" and Google's logo, for when Google's real button is on the page too. */
  label?: string;
  icon?: ReactNode;
}

/** Mock mode: a pretend Google account chooser. The mock API applies the same IITM email rules as the backend. */
export function MockGoogleButton({ onCredential, text = 'continue_with', busy, label, icon }: MockGoogleButtonProps) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const choose = (account: MockGoogleAccount) => {
    setOpen(false);
    onCredential(chooserCredential(account));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(address)) {
      setError('Enter an email address.');
      return;
    }
    choose(name.trim() ? { email: address, name: name.trim() } : { email: address });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="lg" disabled={busy} className="w-full bg-card">
          {busy ? <Spinner /> : (icon ?? <GoogleLogo />)}
          {label ?? LABEL[text]}
        </Button>
      </DialogTrigger>
      {/* One column on phones; from md up, the demo accounts and "Use another account" sit side by side. */}
      <DialogContent className="max-w-md md:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Choose an account</DialogTitle>
          <DialogDescription>
            {DEV_SIGN_IN
              ? 'Development sign-in: the local backend accepts these without Google. Pick a demo account, or type any IITM email to try signing up.'
              : 'Demo mode has no real Google sign-in. Pick a demo account, or type any IITM email to try signing up.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">Demo accounts</p>
            <ul className="-mx-3 flex flex-col gap-1" aria-label="Demo accounts">
              {DEMO_ACCOUNTS.map((account) => (
                <li key={account.key}>
                  <button
                    type="button"
                    onClick={() => choose({ email: account.email, name: account.name })}
                    className="flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition-shadow hover:shadow-neu-inset-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <PersonAvatar name={account.name} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {account.name} <span className="font-normal text-muted-foreground">· {account.label}</span>
                      </span>
                      <span className="block truncate text-sm text-muted-foreground">{account.email}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <Separator className="md:h-auto md:w-px" />
          <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
            <p className="text-sm font-semibold">Use another account</p>
            <Field
              id="mock-google-email"
              label="IITM email"
              error={error}
              hint={`Students: ${STUDENT_EMAIL_EXAMPLE}. Mentors: ${MENTOR_EMAIL_EXAMPLE}.`}
            >
              <Input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field id="mock-google-name" label="Name on the Google account" optional>
              <Input autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Button type="submit">
              Continue <ArrowRight />
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
