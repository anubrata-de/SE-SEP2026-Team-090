import { useEffect, useState, type FormEvent } from 'react';
import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Save, Send } from 'lucide-react';
import { api } from '@/api';
import { Field } from '@/components/Field';
import { PageHeader } from '@/components/PageHeader';
import { QueryView, Spinner } from '@/components/QueryState';
import { CareerEditor } from '@/components/CareerEditor';
import { ProfileLinkFields, linkValues } from '@/components/ProfileLinks';
import { useMe } from '@/context/AuthProvider';
import { AiButton, TagAdvisor } from '@/components/Ai';
import { TagPicker } from '@/components/TagPicker';
import { AccountCard } from '@/components/AccountCard';
import { VerificationBanner } from '@/components/VerificationBanner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { LEVEL_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import { needsProfile } from '@/routes/guards';
import { STUDENT_LEVELS, type Me, type StudentLevel, type StudentProfile, type Tag } from '@/types';

import { AddTerm, addTermKey } from './AddTerm';

const YEARS = Array.from({ length: 6 }, (_, i) => String(new Date().getFullYear() - 1 + i));

function NeedsForm({ profile, tags }: { profile: StudentProfile; tags: Tag[] }) {
  const [level, setLevel] = useState<StudentLevel>(profile.level);
  const [graduation, setGraduation] = useState(profile.expected_graduation);
  const [summary, setSummary] = useState(profile.summary);
  const [tagIds, setTagIds] = useState<number[]>([...profile.pathways, ...profile.domains, ...profile.skills].map((t) => t.id));
  const [career, setCareer] = useState(profile.career);
  const [links, setLinks] = useState(() => linkValues(profile));
  const [tagErrors, setTagErrors] = useState<{ pathway?: string; domain?: string }>({});
  const me = useMe();
  const navigate = useNavigate();
  const client = useQueryClient();
  // A new account's first full save sends it for verification (D-11), or verifies it at once while an
  // admin has automatic verification on (D-17). useAction has fetched `me` again by the time this runs.
  const sending = needsProfile(me);
  const verifiedNow = () => client.getQueryData<Me | null>(['me'])?.verification_status === 'VERIFIED';
  useEffect(() => {
    setLevel(profile.level);
    setGraduation(profile.expected_graduation);
    setSummary(profile.summary);
    setCareer(profile.career);
    setLinks(linkValues(profile));
  }, [profile]);

  const save = useAction(
    (_sending: boolean) => api.updateStudentProfile({ level, expected_graduation: graduation, summary, career, ...links, tag_ids: tagIds }),
    {
      success: (_, sent) => {
        if (!sent) return 'Profile saved';
        return verifiedNow() ? 'Profile saved and your account is verified' : 'Profile sent for verification';
      },
      onSuccess: (_, sent) => {
        if (sent) navigate(verifiedNow() ? '/student' : '/pending');
      },
    },
  );
  const ofType = (type: Tag['type']) => tags.filter((t) => t.type === type);
  const idsOfType = (type: Tag['type']) => tagIds.filter((id) => tags.find((t) => t.id === id)?.type === type);
  const setType = (type: Tag['type']) => (ids: number[]) => setTagIds([...tagIds.filter((id) => tags.find((t) => t.id === id)?.type !== type), ...ids]);
  const addingTerm = useIsMutating({ mutationKey: addTermKey }) > 0;
  const selectTerm = (tag: Tag) => {
    client.setQueryData<Tag[]>(['tags'], (current = []) =>
      [...current.filter((item) => item.id !== tag.id), tag].sort((a, b) => a.name.localeCompare(b.name)),
    );
    setTagIds((current) => [...new Set([...current, tag.id])]);
    if (tag.type === 'DOMAIN') setTagErrors((current) => ({ ...current, domain: undefined }));
    void client.invalidateQueries({ queryKey: ['admin-tags'] });
  };
  const years = YEARS.includes(graduation) ? YEARS : [graduation, ...YEARS];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (addingTerm) return;
    // Until it's verified, an account stays in the admin's queue only with a pathway and a domain.
    if (me.verification_status !== 'VERIFIED') {
      const next = {
        pathway: idsOfType('PATHWAY').length ? undefined : "Choose at least one decision you're facing.",
        domain: idsOfType('DOMAIN').length ? undefined : 'Choose at least one interest.',
      };
      setTagErrors(next);
      if (next.pathway || next.domain) return;
    }
    save.mutate(sending);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Mentoring needs</CardTitle>
        <CardDescription>Choose or add interests and skills to help us suggest mentors.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-6">
          <div className="grid gap-6 md:grid-cols-2">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-semibold">Level</legend>
              <RadioGroup value={level} onValueChange={(v) => setLevel(v as StudentLevel)} className="flex flex-wrap gap-x-6 gap-y-2">
                {STUDENT_LEVELS.map((l) => (
                  <Label key={l} htmlFor={`lvl-${l}`} className="flex items-center gap-2.5 text-[15px] font-medium">
                    <RadioGroupItem id={`lvl-${l}`} value={l} />
                    {LEVEL_LABEL[l].replace(' level', '')}
                  </Label>
                ))}
              </RadioGroup>
            </fieldset>
            <div className="flex flex-col gap-2">
              <Label htmlFor="graduation">Expected graduation</Label>
              <Select value={graduation} onValueChange={setGraduation}>
                <SelectTrigger id="graduation">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y} value={y}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <Field id="summary" label="Your situation" optional hint="A sentence or two. Mentors see this when you send a request.">
            <Textarea rows={3} maxLength={600} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="e.g. Final-year Degree student deciding between a master's and a data role." />
          </Field>
          <div className="-mt-3">
            <AiButton task="profile-summary" input={() => ({ text: summary })} onResult={(out) => setSummary(out.text)}>
              {summary.trim() ? 'Improve with AI' : 'Write it with AI'}
            </AiButton>
          </div>
          <ProfileLinkFields value={links} onChange={setLinks} name={me.name} />
          <CareerEditor
            value={career}
            onChange={setCareer}
            legend="Experience"
            hint="Jobs, internships and study so far, newest first. Mentors see this when you send them a request."
          />
          <TagAdvisor who="STUDENT" text={() => summary} onAdd={(id) => setTagIds((current) => [...new Set([...current, id])])} />
          <TagPicker
            legend="Decisions you're facing"
            hint="Pathways"
            tags={ofType('PATHWAY')}
            value={idsOfType('PATHWAY')}
            onChange={setType('PATHWAY')}
            error={tagErrors.pathway}
          />
          <TagPicker legend="Interests" hint="Domains" tags={ofType('DOMAIN')} value={idsOfType('DOMAIN')} onChange={setType('DOMAIN')} error={tagErrors.domain} />
          <AddTerm type="DOMAIN" onSelect={selectTerm} />
          <TagPicker legend="Skills" tags={ofType('SKILL')} value={idsOfType('SKILL')} onChange={setType('SKILL')} />
          <AddTerm type="SKILL" onSelect={selectTerm} />
          <Button type="submit" size="lg" className="w-fit" disabled={save.isPending || addingTerm}>
            {save.isPending ? <Spinner /> : sending ? <Send /> : <Save />}
            {sending ? 'Save and send for verification' : 'Save profile'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function StudentProfilePage() {
  useTitle('Your profile');
  const profile = useQuery({ queryKey: ['student-profile'], queryFn: () => api.getStudentProfile() });
  const tags = useQuery({ queryKey: ['tags'], queryFn: () => api.listTags() });
  return (
    <>
      <PageHeader title="Your profile" description="What you're deciding, and what you're interested in." />
      <VerificationBanner />
      <QueryView query={profile}>
        {(p) => <QueryView query={tags}>{(t) => <NeedsForm profile={p} tags={t} />}</QueryView>}
      </QueryView>
      <AccountCard />
    </>
  );
}
