import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { CircleAlert, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage, isApiError, type SignupRequired } from '@/api';
import { useAuth } from '@/context/AuthProvider';
import { signupFromState } from '@/pages/auth/hooks/useGoogleSignIn';
import { Field } from '@/components/Field';
import { Spinner } from '@/components/QueryState';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { STUDENT_EMAIL_EXAMPLE } from '@/constants/iitmEmail';
import { LEVEL_LABEL } from '@/constants/labels';
import { useTitle } from '@/hooks/useTitle';
import { STUDENT_LEVELS, type StudentLevel } from '@/types';
import { AuthLayout } from '@/pages/auth/components/AuthLayout';
import { GoogleSignupStep, SignupIdentity } from '@/pages/auth/components/GoogleSignup';

const YEARS = Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() + i));

type Errors = Partial<Record<'name' | 'level' | 'graduation', string>>;

/** Student sign-up: Google first, then level and graduation. Only roll-number IITM accounts get here. */
export function RegisterPage() {
  useTitle('Create an account');
  const location = useLocation();
  const signup = signupFromState(location.state, 'STUDENT');

  return (
    <AuthLayout>
      <Card className="flex w-full max-w-[480px] flex-col gap-6 rounded-2xl p-6 sm:p-10">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[28px] font-bold">Create a student account</h2>
          <p className="text-[15px] text-muted-foreground">
            For IIT Madras BS students. An admin checks every new account before you can send requests.
          </p>
        </div>
        {signup ? (
          <StudentSignupForm key={signup.signup_token} signup={signup} />
        ) : (
          <GoogleSignupStep
            hint={
              <>
                Use your IITM student Google account: the roll-number one, like {STUDENT_EMAIL_EXAMPLE}. Mentors and other
                students never see your email.
              </>
            }
          />
        )}
        <p className="text-[15px]">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-primary hover:text-primary-hover">
            Log in
          </Link>
        </p>
      </Card>
    </AuthLayout>
  );
}

function StudentSignupForm({ signup }: { signup: SignupRequired }) {
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [form, setForm] = useState({ name: signup.name, level: '' as StudentLevel | '', graduation: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const validate = (): Errors => {
    const e: Errors = {};
    if (form.name.trim().length < 2) e.name = 'Enter your full name.';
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
        name: form.name.trim(),
        level: form.level as StudentLevel,
        expected_graduation: form.graduation,
      });
      setUser(user);
      toast.success('Account created', { description: 'An admin will verify it shortly.' });
      navigate('/pending', { replace: true });
    } catch (err) {
      if (isApiError(err) && err.code === 'SIGNUP_EXPIRED') {
        toast.error(err.message);
        navigate('/register', { replace: true, state: null });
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
        <Field id="name" label="Full name" error={errors.name} hint="From your Google account. Mentors see this name.">
          <Input autoComplete="name" value={form.name} onChange={(e) => set('name')(e.target.value)} />
        </Field>
        <fieldset className="flex flex-col gap-3" aria-describedby={errors.level ? 'level-error' : undefined}>
          <legend className="mb-2 text-sm font-semibold">Your level</legend>
          <RadioGroup value={form.level} onValueChange={set('level')} className="grid gap-2 sm:grid-cols-3">
            {STUDENT_LEVELS.map((level) => (
              <Label
                key={level}
                htmlFor={`level-${level}`}
                className="flex h-11 cursor-pointer items-center gap-2.5 rounded-lg border bg-card px-3 font-medium has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary-soft"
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
          Create account
        </Button>
      </form>
    </div>
  );
}
