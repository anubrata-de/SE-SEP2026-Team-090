import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { CircleAlert, GraduationCap, LogIn, ShieldCheck, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { USE_MOCKS, errorMessage } from '@/api';
import { useAuth } from '@/auth/AuthProvider';
import { homePath } from '@/auth/guards';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '@/mocks';
import { Field } from '@/components/Field';
import { Spinner } from '@/components/QueryState';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useTitle } from '@/lib/useTitle';
import type { Me } from '@/types';
import { AuthLayout } from './AuthLayout';

const ICONS = { student: GraduationCap, mentor: UserRound, admin: ShieldCheck } as const;

export function LoginPage() {
  useTitle('Log in');
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const finish = (user: Me) => {
    toast.success(`Welcome back, ${user.role === 'ADMIN' ? user.name : user.name.split(' ')[0]}`);
    navigate(from && from !== '/login' ? from : homePath(user), { replace: true });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setError(null);
    setBusy('form');
    try {
      finish(await login({ email, password }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const demo = async (key: string, demoEmail: string) => {
    setError(null);
    setBusy(key);
    try {
      finish(await login({ email: demoEmail, password: DEMO_PASSWORD }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const primary = DEMO_ACCOUNTS.filter((a) => a.key in ICONS);
  const extra = DEMO_ACCOUNTS.filter((a) => !(a.key in ICONS));

  return (
    <AuthLayout>
      <Card className="flex w-full max-w-[440px] flex-col gap-6 rounded-2xl p-6 sm:p-10">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[28px] font-bold">Log in</h2>
          <p className="text-[15px] text-muted-foreground">Use the email you signed up with.</p>
        </div>

        {error && (
          <Alert variant="destructive" role="alert">
            <CircleAlert aria-hidden="true" />
            <span>{error}</span>
          </Alert>
        )}

        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field id="email" label="Email">
            <Input
              type="email"
              autoComplete="email"
              placeholder="you@ds.study.iitm.ac.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field id="password" label="Password">
            <Input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button type="submit" size="lg" disabled={busy !== null}>
            {busy === 'form' ? <Spinner /> : <LogIn />}
            Log in
          </Button>
        </form>

        {USE_MOCKS && (
          <div className="flex flex-col gap-3 border-t pt-5">
            <p className="text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">Demo: continue as</p>
            <div className="grid grid-cols-3 gap-2">
              {primary.map((account) => {
                const Icon = ICONS[account.key as keyof typeof ICONS];
                return (
                  <Tooltip key={account.key}>
                    <TooltipTrigger asChild>
                      <Button variant="outline" disabled={busy !== null} onClick={() => demo(account.key, account.email)} className="px-2">
                        {busy === account.key ? <Spinner /> : <Icon />}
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
                  disabled={busy !== null}
                  onClick={() => demo(account.key, account.email)}
                  title={account.note}
                >
                  {account.label}
                </Button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              Every demo account uses the password <code className="rounded bg-muted px-1.5 py-0.5 text-foreground">{DEMO_PASSWORD}</code>.
            </p>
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
