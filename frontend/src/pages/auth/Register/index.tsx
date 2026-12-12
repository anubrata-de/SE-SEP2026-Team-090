import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { CircleAlert, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage, isApiError, type SignupRequired } from '@/api';
import { useAuth } from '@/context/AuthProvider';
import { homePath } from '@/routes/guards';
import { signupFromState } from '@/pages/auth/hooks/useGoogleSignIn';
import { Spinner } from '@/components/QueryState';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LEVEL_LABEL } from '@/constants/labels';
import { useTitle } from '@/hooks/useTitle';
import { STUDENT_LEVELS, type StudentLevel } from '@/types';
import { AuthLayout } from '@/pages/auth/components/AuthLayout';
import { SignupIdentity } from '@/pages/auth/components/GoogleSignup';

const YEARS = Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() + i));

type Errors = Partial<Record<'level' | 'graduation', string>>;

/**
 * A student's first sign-in: Google gave us their name and email, so all that's left is their profile.
 * Submitting it creates the account; every later sign-in goes straight in. Reached only from the sign-in.
 */
export function RegisterPage() {
  useTitle('Your student profile');
  const location = useLocation();
  const signup = signupFromState(location.state, 'STUDENT');
  if (!signup) return <Navigate to="/login" replace />;

  return (
    <AuthLayout>
      <Card className="flex w-full max-w-[480px] flex-col gap-6 rounded-[32px] shadow-neu-xl p-6 sm:p-10">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[28px] font-bold">Welcome, {signup.name.split(' ')[0]}</h2>
          <p className="text-[15px] text-muted-foreground">
            First, tell us where you are in the programme. Next you'll fill in your profile, and an admin checks it before you
            can send requests.
          </p>
        </div>
        <StudentSignupForm key={signup.signup_token} signup={signup} />
      </Card>
    </AuthLayout>
  );
}

function StudentSignupForm({ signup }: { signup: SignupRequired }) {
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [form, setForm] = useState({ level: '' as StudentLevel | '', graduation: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const validate = (): Errors => {
    const e: Errors = {};
    if (!form.level) e.level = 'Choose your level.';
    if (!form.graduation) e.graduation = 'Choose your expected graduation year.';
    return e;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setFormError(null);
    try {
      const user = await api.register({
        google_signup_token: signup.signup_token,
        level: form.level as StudentLevel,
        expected_graduation: form.graduation,
      });
      setUser(user);
      toast.success('Account created', {
        description: "Next, tell us what you're deciding. An admin verifies your account once your profile is filled in.",
      });
      navigate(homePath(user), { replace: true });
    } catch (err) {
      if (isApiError(err) && err.code === 'SIGNUP_EXPIRED') {
        toast.error(err.message);
        navigate('/login', { replace: true });
      } else {
        setFormError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <SignupIdentity signup={signup} />
      {formError && (
        <Alert variant="destructive" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>{formError}</span>
        </Alert>
      )}
      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <fieldset className="flex flex-col gap-3" aria-describedby={errors.level ? 'level-error' : undefined}>
          <legend className="mb-2 text-sm font-semibold">Your level</legend>
          <RadioGroup value={form.level} onValueChange={set('level')} className="grid gap-2 sm:grid-cols-3">
            {STUDENT_LEVELS.map((level) => (
              <Label
                key={level}
                htmlFor={`level-${level}`}
                className="flex h-12 cursor-pointer items-center gap-2.5 rounded-2xl bg-background px-3.5 font-medium shadow-neu-xs transition-shadow has-[[data-state=checked]]:text-primary has-[[data-state=checked]]:shadow-neu-inset-xs"
              >
                <RadioGroupItem id={`level-${level}`} value={level} />
                {LEVEL_LABEL[level].replace(' level', '')}
              </Label>
            ))}
          </RadioGroup>
          {errors.level && (
            <p id="level-error" className="text-sm font-medium text-destructive-text">
              {errors.level}
            </p>
          )}
        </fieldset>
        <div className="flex flex-col gap-2">
          <Label htmlFor="graduation">Expected graduation</Label>
          <Select value={form.graduation} onValueChange={set('graduation')}>
            <SelectTrigger
              id="graduation"
              aria-invalid={errors.graduation ? true : undefined}
              aria-describedby={errors.graduation ? 'graduation-error' : undefined}
            >
              <SelectValue placeholder="Choose a year" />
            </SelectTrigger>
            <SelectContent>
              {YEARS.map((y) => (
                <SelectItem key={y} value={y}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.graduation && (
            <p id="graduation-error" className="text-sm font-medium text-destructive-text">
              {errors.graduation}
            </p>
          )}
        </div>
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? <Spinner /> : <UserPlus />}
          Save and continue
        </Button>
      </form>
    </div>
  );
}
