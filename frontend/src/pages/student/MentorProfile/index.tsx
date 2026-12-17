import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, Lightbulb, Lock, Send, Star } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage, isApiError } from '@/api';
import { Field } from '@/components/Field';
import { BackLink } from '@/components/PageHeader';
import { PersonAvatar } from '@/components/PersonAvatar';
import { QueryView, Spinner } from '@/components/QueryState';
import { CareerTimeline } from '@/components/CareerTimeline';
import { ProfileLinks } from '@/components/ProfileLinks';
import { AvailabilityLine } from '@/pages/student/components/MentorCard';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { MODES_OFFERED_LABEL, MODE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { RULES } from '@/constants/rules';
import { useTitle } from '@/hooks/useTitle';
import { cn } from '@/utils/cn';
import { MODES, type CoachResult, type MentorDetail, type Mode } from '@/types';

/** Where to send the student when they can't request this mentor. */
function eligibilityLink(detail: MentorDetail): { to: string; label: string } | null {
  switch (detail.request_eligibility.code) {
    case 'PENDING_LIMIT':
    case 'DUPLICATE_PENDING':
      return { to: '/student/requests', label: 'See your requests' };
    case 'ALREADY_MENTORED':
      return detail.relationship?.kind === 'MENTORSHIP' ? { to: `/mentorships/${detail.relationship.mentorship_id}`, label: 'Open your mentorship' } : null;
    case 'MENTOR_FULL':
    case 'NOT_ACCEPTING':
    case 'COOLDOWN':
      return { to: '/mentors', label: 'See suggested mentors' };
    default:
      return null;
  }
}

const FIT_ALERT = { GOOD: 'success', PARTIAL: 'info', WEAK: 'warning' } as const;

/** What the request coach found. Suggestions only: sending is never blocked. */
function CoachPanel({ result }: { result: CoachResult }) {
  const { tips, fit } = result;
  return (
    <section aria-label="Suggestions for your request" className="flex flex-col gap-3">
      {fit && (
        <Alert variant={FIT_ALERT[fit.level]}>
          {fit.level === 'GOOD' ? <CircleCheck aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
          <div className="flex flex-col gap-1">
            <span>{fit.message}</span>
            {fit.better.length > 0 && (
              <span>
                Closer to this question:{' '}
                {fit.better.map((m, i) => (
                  <span key={m.id}>
                    {i > 0 && ', '}
                    <Link to={`/mentors/${m.id}`} className="font-semibold underline underline-offset-4">
                      {m.name}
                    </Link>{' '}
                    ({m.current_role})
                  </span>
                ))}
              </span>
            )}
          </div>
        </Alert>
      )}
      {tips.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {tips.map((tip) => (
            <li key={tip.code} className="flex gap-2.5 text-[15px]">
              <Lightbulb aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
              <span>{tip.message}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[15px] text-success">Clear and specific. It's ready to send.</p>
      )}
    </section>
  );
}

function RequestForm({ mentor }: { mentor: MentorDetail }) {
  const navigate = useNavigate();
  const first = mentor.name.split(' ')[0] ?? mentor.name;
  const pathways = useQuery({ queryKey: ['tags', 'PATHWAY'], queryFn: () => api.listTags({ type: 'PATHWAY' }) });
  const offered = MODES.filter((m) => mentor.modes_offered === 'BOTH' || mentor.modes_offered === m);
  const ongoingBlocked = mentor.ongoing_limit_reached;
  const defaultMode: Mode = offered.includes('ONGOING') && !ongoingBlocked ? 'ONGOING' : 'ONE_OFF';

  const [decision, setDecision] = useState('');
  const [tried, setTried] = useState('');
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!decision && pathways.data?.length) {
      const match = pathways.data.find((p) => mentor.pathways.some((mp) => mp.id === p.id));
      setDecision(String((match ?? pathways.data[0])?.id ?? ''));
    }
  }, [pathways.data, decision, mentor.pathways]);

  const send = useAction(
    () =>
      api.createRequest({
        mentor_id: mentor.id,
        decision_tag_id: Number(decision),
        already_tried: tried.trim(),
        question: question.trim(),
        mode,
      }),
    {
      toastError: false,
      onSuccess: () => {
        toast.success(`Request sent to ${mentor.name}`, { description: `${first} has ${RULES.expiryDays} days to reply.` });
        navigate('/student/requests');
      },
    },
  );

  // The coach's result belongs to the draft it checked: after an edit it's out of date, even if it arrives later.
  const draft = { decision, tried: tried.trim(), question: question.trim() };
  const check = useMutation({
    mutationFn: (checked: typeof draft) =>
      api.coachRequest({
        mentor_id: mentor.id,
        decision_tag_id: checked.decision ? Number(checked.decision) : null,
        already_tried: checked.tried,
        question: checked.question,
      }),
  });
  const checkedThisDraft =
    check.variables?.decision === draft.decision && check.variables.tried === draft.tried && check.variables.question === draft.question;

  const length = question.trim().length;
  const lengthOk = length >= RULES.questionMin && length <= RULES.questionMax;
  const eligibility = mentor.request_eligibility;
  const link = eligibilityLink(mentor);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!decision) next.decision = 'Choose the decision you are facing.';
    if (tried.trim().length < 10) next.tried = 'Tell the mentor what you have already tried (at least 10 characters).';
    if (!lengthOk) next.question = `Your question needs ${RULES.questionMin} to ${RULES.questionMax} characters.`;
    setErrors(next);
    if (Object.keys(next).length) return;
    send.mutate(undefined, {
      onError: (err) => {
        if (isApiError(err) && err.fields) {
          const field = Object.keys(err.fields)[0];
          const map: Record<string, string> = { already_tried: 'tried', decision_tag_id: 'decision' };
          setErrors({ [map[field ?? ''] ?? field ?? 'form']: err.message });
        } else {
          setErrors({ form: errorMessage(err) });
        }
      },
    });
  };

  return (
    <Card className="flex flex-col gap-5 p-6 sm:p-7">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-bold">Ask {first} for guidance</h2>
        <p className="text-[15px] text-muted-foreground">
          Specific questions get better answers. If {first} doesn't reply within {RULES.expiryDays} days, the request expires and you can
          ask someone else.
        </p>
      </div>

      {!eligibility.allowed && (
        <Alert variant="warning">
          <CircleAlert aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <span>{eligibility.message}</span>
            {link && (
              <Link to={link.to} className="w-fit font-semibold underline underline-offset-4">
                {link.label}
              </Link>
            )}
          </div>
        </Alert>
      )}
      {errors.form && (
        <Alert variant="destructive" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>{errors.form}</span>
        </Alert>
      )}

      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <fieldset disabled={!eligibility.allowed || send.isPending} className="flex flex-col gap-5 disabled:opacity-70">
          <div className="flex flex-col gap-2">
            <Label htmlFor="decision">What decision are you facing?</Label>
            <Select value={decision} onValueChange={setDecision} disabled={!eligibility.allowed}>
              <SelectTrigger id="decision" aria-invalid={errors.decision ? true : undefined}>
                <SelectValue placeholder="Choose a pathway" />
              </SelectTrigger>
              <SelectContent>
                {pathways.data?.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.decision && <p className="text-sm font-medium text-destructive-text">{errors.decision}</p>}
          </div>

          <Field id="tried" label="What have you already tried?" error={errors.tried} hint="Courses, people you've asked, research you've done.">
            <Textarea rows={3} value={tried} onChange={(e) => setTried(e.target.value)} />
          </Field>

          <div className="flex flex-col gap-2">
            <Label htmlFor="question">Your question</Label>
            <Textarea
              id="question"
              rows={5}
              value={question}
              maxLength={RULES.questionMax + 50}
              onChange={(e) => setQuestion(e.target.value)}
              aria-describedby="question-count"
              aria-invalid={errors.question ? true : undefined}
            />
            <p
              id="question-count"
              aria-live="polite"
              className={cn('text-sm', length > RULES.questionMax ? 'font-semibold text-destructive-text' : lengthOk ? 'text-success' : 'text-muted-foreground')}
            >
              {length} of {RULES.questionMax} characters · at least {RULES.questionMin}
            </p>
            {errors.question && <p className="text-sm font-medium text-destructive-text">{errors.question}</p>}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">What kind of help?</legend>
            <RadioGroup value={mode} onValueChange={(v) => setMode(v as Mode)} className="flex flex-wrap gap-x-6 gap-y-2">
              {MODES.map((m) => {
                const notOffered = !offered.includes(m);
                const blocked = m === 'ONGOING' && ongoingBlocked;
                return (
                  <Label key={m} htmlFor={`mode-${m}`} className={cn('flex items-center gap-2.5 text-[15px] font-medium', (notOffered || blocked) && 'text-muted-foreground')}>
                    <RadioGroupItem id={`mode-${m}`} value={m} disabled={notOffered || blocked} />
                    {MODE_LABEL[m]}
                  </Label>
                );
              })}
            </RadioGroup>
            {mentor.modes_offered !== 'BOTH' && (
              <p className="text-sm text-muted-foreground">{first} offers {MODES_OFFERED_LABEL[mentor.modes_offered].toLowerCase()} only.</p>
            )}
            {ongoingBlocked && (
              <p className="text-sm text-muted-foreground">
                You already have {RULES.ongoingLimit} ongoing mentorships, the most allowed. One-off calls don't count.
              </p>
            )}
          </fieldset>
        </fieldset>

        {check.data && checkedThisDraft && <CoachPanel result={check.data} />}
        {check.data && !checkedThisDraft && (
          <p role="status" className="text-sm text-muted-foreground">You've changed your request since it was checked. Check it again for new tips.</p>
        )}
        {check.isError && checkedThisDraft && (
          <p className="text-sm text-muted-foreground">Couldn't check your request just now. You can still send it.</p>
        )}

        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => check.mutate(draft)}
            disabled={!eligibility.allowed || check.isPending || !question.trim()}
            className="sm:flex-1"
          >
            {check.isPending ? <Spinner /> : <Lightbulb />}
            {check.data ? 'Check again' : 'Check my request'}
          </Button>
          <Button type="submit" size="lg" disabled={!eligibility.allowed || send.isPending} className="sm:flex-1">
            {send.isPending ? <Spinner /> : <Send />}
            Send request
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function MentorProfilePage() {
  const { id } = useParams();
  const query = useQuery({ queryKey: ['mentor', Number(id)], queryFn: () => api.getMentor(Number(id)) });
  useTitle(query.data?.name ?? 'Mentor');

  return (
    <>
      <BackLink to="/mentors" label="Back to mentors" />
      <QueryView query={query}>
        {(mentor) => (
          <div className="flex flex-wrap items-start gap-6">
            <Card className="flex min-w-0 flex-[1_1_420px] flex-col gap-6 p-6 sm:p-7">
              <div className="flex items-center gap-4">
                <PersonAvatar name={mentor.name} size="xl" />
                <div className="flex min-w-0 flex-col gap-1">
                  <h1 className="text-[28px] font-bold leading-tight">{mentor.name}</h1>
                  <span className="text-[15px] text-muted-foreground">
                    Verified graduate · BS {mentor.graduation_year} · {mentor.current_role}, {mentor.organisation}
                  </span>
                  <ProfileLinks links={mentor} name={mentor.name} />
                </div>
              </div>

              <dl className="grid grid-cols-1 gap-4 rounded-2xl p-5 shadow-neu-inset-sm sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <dt className="text-sm text-muted-foreground">Places</dt>
                  <dd>
                    <AvailabilityLine mentor={mentor} />
                  </dd>
                </div>
                <div className="flex flex-col gap-1">
                  <dt className="text-sm text-muted-foreground">Rating</dt>
                  <dd className="font-semibold">
                    {mentor.rating.average !== null ? (
                      <span className="flex items-center gap-1.5">
                        <Star className="size-4 fill-warning text-warning" aria-hidden="true" />
                        {mentor.rating.average.toFixed(1)} from {mentor.rating.count}
                      </span>
                    ) : (
                      <span className="text-sm font-medium text-muted-foreground">Shown after {mentor.rating.min_count} ratings</span>
                    )}
                  </dd>
                </div>
                <div className="flex flex-col gap-1">
                  <dt className="text-sm text-muted-foreground">Usually replies</dt>
                  <dd className="font-semibold">
                    {mentor.median_reply_days === null
                      ? 'No replies yet'
                      : mentor.median_reply_days < 1
                        ? 'Within a day'
                        : `In ${Math.round(mentor.median_reply_days)} day${Math.round(mentor.median_reply_days) === 1 ? '' : 's'}`}
                  </dd>
                </div>
              </dl>

              <section className="flex flex-col gap-3">
                <h2 className="text-lg font-bold">Can help with</h2>
                <div className="flex flex-wrap gap-2">
                  {[...mentor.pathways, ...mentor.domains, ...mentor.skills].map((t) => (
                    <Badge key={t.id} variant={t.type === 'PATHWAY' ? 'default' : 'tag'} className="px-3 py-1.5 text-sm">
                      {t.name}
                    </Badge>
                  ))}
                  {mentor.pathways.length + mentor.domains.length + mentor.skills.length === 0 && (
                    <span className="text-[15px] text-muted-foreground">No expertise tags yet.</span>
                  )}
                </div>
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="text-lg font-bold">How {mentor.name.split(' ')[0]} can help</h2>
                <p className="text-base leading-relaxed text-subtle">{mentor.experience}</p>
              </section>
              <section className="flex flex-col gap-4">
                <h2 className="text-lg font-bold">Career path</h2>
                <CareerTimeline entries={mentor.career} graduationYear={mentor.graduation_year} />
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="text-lg font-bold">Offers</h2>
                <p className="text-base text-subtle">{MODES_OFFERED_LABEL[mentor.modes_offered]}</p>
              </section>
              <p className="flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[15px] text-primary-hover shadow-neu-inset-sm">
                <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                Contact details stay private on both sides. You'll talk through the mentorship thread and session links.
              </p>
            </Card>
            <div className="min-w-0 flex-[1_1_380px]">
              <RequestForm mentor={mentor} />
            </div>
          </div>
        )}
      </QueryView>
    </>
  );
}
