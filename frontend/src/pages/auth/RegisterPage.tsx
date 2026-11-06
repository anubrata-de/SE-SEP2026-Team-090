import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { CircleAlert, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage, isApiError } from '@/api';
import { useAuth } from '@/auth/AuthProvider';
import { Field } from '@/components/Field';
import { Spinner } from '@/components/QueryState';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LEVEL_LABEL } from '@/lib/labels';
import { useTitle } from '@/lib/useTitle';
import { STUDENT_LEVELS, type StudentLevel } from '@/types';
import { AuthLayout } from './AuthLayout';

const IITM_EMAIL = /^[^\s@]+@(ds\.)?study\.iitm\.ac\.in$/i;
const YEARS = Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() + i));

type Errors = Partial<Record<'name' | 'email' | 'password' | 'confirm' | 'level' | 'graduation', string>>;

export function RegisterPage() {
  useTitle('Create an account');
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '', level: '' as StudentLevel | '', graduation: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const validate = (): Errors => {
    const e: Errors = {};
    if (form.name.trim().length < 2) e.name = 'Enter your full name.';
    if (!IITM_EMAIL.test(form.email.trim())) e.email = 'Use your IITM BS student email, ending in @ds.study.iitm.ac.in.';
    if (form.password.length < 8) e.password = 'Use at least 8 characters.';
    if (form.confirm !== form.password) e.confirm = "The passwords don't match.";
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
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        level: form.level as StudentLevel,
        expected_graduation: form.graduation,
      });
      setUser(user);
      toast.success('Account created', { description: 'An admin will verify it shortly.' });
      navigate('/pending', { replace: true });
    } catch (err) {
      if (isApiError(err) && err.code === 'EMAIL_TAKEN') setErrors({ email: err.message });
      else setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <Card className="flex w-full max-w-[480px] flex-col gap-6 rounded-2xl p-6 sm:p-10">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[28px] font-bold">Create a student account</h2>
          <p className="text-[15px] text-muted-foreground">
            For IIT Madras BS students. An admin checks every new account before you can send requests.
          </p>
        </div>
        {formError && (
          <Alert variant="destructive" role="alert">
            <CircleAlert aria-hidden="true" />
            <span>{formError}</span>
          </Alert>
        )}
        <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <Field id="name" label="Full name" error={errors.name}>
            <Input autoComplete="name" value={form.name} onChange={(e) => set('name')(e.target.value)} />
          </Field>
          <Field id="email" label="IITM student email" error={errors.email} hint="Other students and mentors never see it.">
            <Input
              type="email"
              autoComplete="email"
              placeholder="you@ds.study.iitm.ac.in"
              value={form.email}
              onChange={(e) => set('email')(e.target.value)}
            />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="password" label="Password" error={errors.password}>
              <Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => set('password')(e.target.value)} />
            </Field>
            <Field id="confirm" label="Confirm password" error={errors.confirm}>
              <Input type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => set('confirm')(e.target.value)} />
            </Field>
          </div>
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
              <SelectTrigger id="graduation" aria-invalid={errors.graduation ? true : undefined} aria-describedby={errors.graduation ? 'graduation-error' : undefined}>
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
