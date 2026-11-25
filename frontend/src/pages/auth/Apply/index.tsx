import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { CircleAlert, Send } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage, isApiError, type SignupRequired } from '@/api';
import { useAuth } from '@/context/AuthProvider';
import { signupFromState } from '@/pages/auth/hooks/useGoogleSignIn';
import { Field } from '@/components/Field';
import { Spinner } from '@/components/QueryState';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { MENTOR_EMAIL_EXAMPLE } from '@/constants/iitmEmail';
import { MODES_OFFERED_LABEL } from '@/constants/labels';
import { useTitle } from '@/hooks/useTitle';
import { MODES_OFFERED, type ModesOffered } from '@/types';
import { AuthLayout } from '@/pages/auth/components/AuthLayout';
import { GoogleSignupStep, SignupIdentity } from '@/pages/auth/components/GoogleSignup';

const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: THIS_YEAR - 2020 }, (_, i) => String(THIS_YEAR - i));

type Key = 'name' | 'year' | 'role' | 'org' | 'experience' | 'confirms';

/** Mentor application: Google first, then the application. Only IITM alumni accounts (@alumni.iitm.ac.in) get here. */
export function ApplyPage() {
  useTitle('Apply to mentor');
  const location = useLocation();
  const signup = signupFromState(location.state, 'MENTOR');

  return (
    <AuthLayout>
      <Card className="flex w-full max-w-[560px] flex-col gap-6 rounded-2xl p-6 sm:p-10">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[28px] font-bold">Apply to mentor</h2>
          <p className="text-[15px] text-muted-foreground">
            For IIT Madras BS graduates and alumni. An admin verifies every mentor before students can find you.
          </p>
        </div>
        {signup ? (
          <MentorApplicationForm key={signup.signup_token} signup={signup} />
        ) : (
          <GoogleSignupStep
            hint={
              <>
                Use your IITM alumni Google account, like {MENTOR_EMAIL_EXAMPLE}. Students never see your email.
              </>
            }
          />
        )}
        <p className="text-[15px]">
          Already applied?{' '}
          <Link to="/login" className="font-semibold text-primary hover:text-primary-hover">
            Log in
          </Link>
        </p>
      </Card>
    </AuthLayout>
  );
}

function MentorApplicationForm({ signup }: { signup: SignupRequired }) {
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [form, setForm] = useState({
    name: signup.name,
    year: '',
    role: '',
    org: '',
    experience: '',
    modes: 'BOTH' as ModesOffered,
    confirms: false,
  });
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Partial<Record<Key, string>> = {};
    if (form.name.trim().length < 2) e.name = 'Enter your full name.';
    if (!form.year) e.year = 'Choose your graduation year.';
    if (form.role.trim().length < 2) e.role = 'Tell students what you do now.';
    if (form.org.trim().length < 2) e.org = 'Add your organisation or university.';
    if (form.experience.trim().length < 20) e.experience = 'Write at least 20 characters so students know how you can help.';
    if (!form.confirms) e.confirms = 'Only IITM BS graduates can mentor.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setFormError(null);
    try {
      const user = await api.applyAsMentor({
        google_signup_token: signup.signup_token,
        name: form.name.trim(),
        graduation_year: Number(form.year),
        current_role: form.role.trim(),
        organisation: form.org.trim(),
        experience: form.experience.trim(),
        modes_offered: form.modes,
        confirms_graduate: form.confirms,
      });
      setUser(user);
      toast.success('Application sent', { description: 'An admin will check it against alumni records.' });
      navigate('/pending', { replace: true });
    } catch (err) {
      if (isApiError(err) && err.code === 'SIGNUP_EXPIRED') {
        toast.error(err.message);
        navigate('/apply', { replace: true, state: null });
      } else {
        setFormError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const text = (key: 'name' | 'role' | 'org') => ({
    value: form[key],
    onChange: (ev: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: ev.target.value })),
  });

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
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="name" label="Full name" error={errors.name} hint="From your Google account.">
            <Input autoComplete="name" {...text('name')} />
          </Field>
          <div className="flex flex-col gap-2">
            <Label htmlFor="year">BS graduation year</Label>
            <Select value={form.year} onValueChange={(year) => setForm((f) => ({ ...f, year }))}>
              <SelectTrigger id="year" aria-invalid={errors.year ? true : undefined}>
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
            {errors.year && <p className="text-sm font-medium text-destructive-text">{errors.year}</p>}
          </div>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="role" label="Current role" error={errors.role}>
            <Input placeholder="e.g. Data analyst, MS student" {...text('role')} />
          </Field>
          <Field id="org" label="Organisation or university" error={errors.org}>
            <Input placeholder="e.g. E-commerce company" {...text('org')} />
          </Field>
        </div>
        <Field
          id="experience"
          label="How you can help"
          error={errors.experience}
          hint="Students read this on your profile. You can add expertise tags after applying."
        >
          <Textarea rows={4} value={form.experience} onChange={(ev) => setForm((f) => ({ ...f, experience: ev.target.value }))} />
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">What can you offer?</legend>
          <RadioGroup value={form.modes} onValueChange={(v) => setForm((f) => ({ ...f, modes: v as ModesOffered }))}>
            {MODES_OFFERED.map((mode) => (
              <Label key={mode} htmlFor={`mode-${mode}`} className="flex cursor-pointer items-center gap-2.5 py-1 text-[15px] font-medium">
                <RadioGroupItem id={`mode-${mode}`} value={mode} />
                {MODES_OFFERED_LABEL[mode]}
              </Label>
            ))}
          </RadioGroup>
        </fieldset>
        <div className="flex flex-col gap-2">
          <Label htmlFor="confirms" className="flex cursor-pointer items-start gap-3 text-[15px] font-medium leading-snug">
            <Checkbox
              id="confirms"
              checked={form.confirms}
              onCheckedChange={(v) => setForm((f) => ({ ...f, confirms: v === true }))}
              className="mt-0.5"
            />
            I have graduated from the IIT Madras BS programme. Current students can't mentor.
          </Label>
          {errors.confirms && <p className="text-sm font-medium text-destructive-text">{errors.confirms}</p>}
        </div>
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? <Spinner /> : <Send />}
          Send application
        </Button>
      </form>
    </div>
  );
}
