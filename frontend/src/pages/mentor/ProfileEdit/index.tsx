import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Save, Send } from 'lucide-react';
import { api, isApiError } from '@/api';
import { useMe } from '@/context/AuthProvider';
import { Field } from '@/components/Field';
import { PageHeader } from '@/components/PageHeader';
import { QueryView, Spinner } from '@/components/QueryState';
import { AiButton, TagAdvisor } from '@/components/Ai';
import { TagPicker } from '@/components/TagPicker';
import { CapacityPanel } from '@/pages/mentor/components/CapacityPanel';
import { CareerEditor } from '@/components/CareerEditor';
import { ProfileLinkFields, linkValues } from '@/components/ProfileLinks';
import { AccountCard } from '@/components/AccountCard';
import { VerificationBanner } from '@/components/VerificationBanner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { MODES_OFFERED_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import { needsProfile } from '@/routes/guards';
import { MODES_OFFERED, type CareerEntry, type MentorProfile, type ModesOffered, type Tag } from '@/types';

const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: THIS_YEAR - 2020 }, (_, i) => String(THIS_YEAR - i));

function ProfileForm({ profile, tags }: { profile: MentorProfile; tags: Tag[] }) {
  const [year, setYear] = useState(String(profile.graduation_year));
  const [role, setRole] = useState(profile.current_role);
  const [org, setOrg] = useState(profile.organisation);
  const [experience, setExperience] = useState(profile.experience);
  const [career, setCareer] = useState<CareerEntry[]>(profile.career);
  const [modes, setModes] = useState<ModesOffered>(profile.modes_offered);
  const [tagIds, setTagIds] = useState<number[]>([...profile.pathways, ...profile.domains, ...profile.skills].map((t) => t.id));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [links, setLinks] = useState(() => linkValues(profile));
  const me = useMe();
  const navigate = useNavigate();
  // A new application's first full save sends it for verification (D-11).
  const sending = needsProfile(me);

  const save = useAction(
    (_sending: boolean) =>
      api.updateMentorProfile({
        graduation_year: Number(year),
        current_role: role.trim(),
        organisation: org.trim(),
        experience: experience.trim(),
        career,
        ...links,
        modes_offered: modes,
        tag_ids: tagIds,
      }),
    {
      success: (_, sent) => (sent ? 'Application sent for verification' : 'Profile saved'),
      onSuccess: (_, sent) => {
        if (sent) navigate('/pending');
      },
      toastError: false,
    },
  );
  const typeOf = (id: number) => tags.find((t) => t.id === id)?.type;
  const ofType = (type: Tag['type']) => tags.filter((t) => t.type === type);
  const setType = (type: Tag['type']) => (ids: number[]) => setTagIds([...tagIds.filter((id) => typeOf(id) !== type), ...ids]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (role.trim().length < 2) next.role = 'Tell students what you do now.';
    if (org.trim().length < 2) next.org = 'Add your organisation or university.';
    if (experience.trim().length < 20) next.experience = 'Write at least 20 characters.';
    // Until it's verified, an account stays in the admin's queue only with a pathway and a domain.
    if (me.verification_status !== 'VERIFIED') {
      if (!tagIds.some((id) => typeOf(id) === 'PATHWAY')) next.pathway = 'Choose at least one pathway.';
      if (!tagIds.some((id) => typeOf(id) === 'DOMAIN')) next.domain = 'Choose at least one domain.';
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    save.mutate(sending, {
      onError: (err) => setErrors({ form: isApiError(err) ? err.message : 'Could not save.' }),
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>What you offer</CardTitle>
        <CardDescription>Students search and get suggestions on these. Pick from the lists so matching stays consistent.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
          <div className="grid gap-5 md:grid-cols-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="grad-year">BS graduation year</Label>
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger id="grad-year">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {YEARS.map((y) => (
                    <SelectItem key={y} value={y}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Field id="role" label="Current role" error={errors.role}>
              <Input value={role} onChange={(e) => setRole(e.target.value)} />
            </Field>
            <Field id="org" label="Organisation or university" error={errors.org}>
              <Input value={org} onChange={(e) => setOrg(e.target.value)} />
            </Field>
          </div>
          <Field id="experience" label="How you can help" error={errors.experience} hint="Shown on your profile.">
            <Textarea rows={4} maxLength={1000} value={experience} onChange={(e) => setExperience(e.target.value)} />
          </Field>
          <div className="-mt-3">
            <AiButton task="mentor-profile" input={() => ({ text: experience })} onResult={(out) => setExperience(out.text)}>
              {experience.trim() ? 'Improve with AI' : 'Write it with AI'}
            </AiButton>
          </div>
          <ProfileLinkFields value={links} onChange={setLinks} name={me.name} />
          <CareerEditor value={career} onChange={setCareer} />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">What you offer</legend>
            <RadioGroup value={modes} onValueChange={(v) => setModes(v as ModesOffered)} className="flex flex-wrap gap-x-6 gap-y-2">
              {MODES_OFFERED.map((m) => (
                <Label key={m} htmlFor={`offer-${m}`} className="flex items-center gap-2.5 text-[15px] font-medium">
                  <RadioGroupItem id={`offer-${m}`} value={m} />
                  {MODES_OFFERED_LABEL[m]}
                </Label>
              ))}
            </RadioGroup>
          </fieldset>
          <TagAdvisor who="MENTOR" text={() => experience} onAdd={(id) => setTagIds((current) => [...new Set([...current, id])])} />
          <TagPicker
            legend="Pathways you can speak to"
            tags={ofType('PATHWAY')}
            value={tagIds.filter((id) => typeOf(id) === 'PATHWAY')}
            onChange={setType('PATHWAY')}
            error={errors.pathway}
          />
          <TagPicker
            legend="Domains"
            tags={ofType('DOMAIN')}
            value={tagIds.filter((id) => typeOf(id) === 'DOMAIN')}
            onChange={setType('DOMAIN')}
            error={errors.domain}
          />
          <TagPicker legend="Skills" tags={ofType('SKILL')} value={tagIds.filter((id) => typeOf(id) === 'SKILL')} onChange={setType('SKILL')} />
          {errors.form && <p className="text-sm font-medium text-destructive-text">{errors.form}</p>}
          <Button type="submit" size="lg" className="w-fit" disabled={save.isPending}>
            {save.isPending ? <Spinner /> : sending ? <Send /> : <Save />}
            {sending ? 'Save and send for verification' : 'Save profile'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function MentorProfileEditPage() {
  useTitle('Your profile');
  const me = useMe();
  const profile = useQuery({ queryKey: ['mentor-profile'], queryFn: () => api.getMentorProfile() });
  const tags = useQuery({ queryKey: ['tags'], queryFn: () => api.listTags() });
  return (
    <>
      <PageHeader title="Your mentor profile" description="What students see when they find you, and how many mentees you can take." />
      <VerificationBanner />
      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[999_1_560px]">
          <QueryView query={profile}>{(p) => <QueryView query={tags}>{(t) => <ProfileForm profile={p} tags={t} />}</QueryView>}</QueryView>
        </div>
        <div className="min-w-0 flex-[1_1_300px]">
          <CapacityPanel />
          {me.verification_status !== 'VERIFIED' && (
            <p className="mt-3 text-sm text-muted-foreground">Students can find you once an admin verifies your account.</p>
          )}
        </div>
      </div>
      <AccountCard />
    </>
  );
}
