import { useState } from 'react';
import { AiButton } from '@/components/Ai';
import { CalendarPlus } from 'lucide-react';
import { api, isApiError } from '@/api';
import { Field } from '@/components/Field';
import { Spinner } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { fromIstInput, toIstInput } from '@/utils/format';
import { useAction } from '@/cachingClient/query';
import type { Mentorship } from '@/types';

const DURATIONS = ['30', '45', '60', '90'];

function defaultTime(): string {
  // 7 PM IST, two days from now.
  return `${toIstInput(new Date(Date.now() + 2 * 86_400_000)).slice(0, 10)}T19:00`;
}

/** D-13: a proposal is only a suggestion until the other participant confirms it. */
export function ProposeSessionDialog({ mentorship, otherName, disabledReason }: { mentorship: Mentorship; otherName: string; disabledReason: string | null }) {
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState(defaultTime);
  const [duration, setDuration] = useState('45');
  const [agenda, setAgenda] = useState('');
  const [link, setLink] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const first = otherName.split(' ')[0];

  const propose = useAction(
    () =>
      api.proposeSession(mentorship.id, {
        scheduled_at: fromIstInput(when),
        duration_min: Number(duration),
        agenda: agenda.trim(),
        meet_link: link.trim() || undefined,
      }),
    {
      success: `Proposed. It's booked once ${first} confirms.`,
      toastError: false,
      onSuccess: () => {
        setOpen(false);
        setAgenda('');
        setLink('');
      },
    },
  );

  const submit = () => {
    const next: Record<string, string> = {};
    if (!when || new Date(fromIstInput(when)).getTime() <= Date.now()) next.when = 'Pick a time in the future.';
    if (agenda.trim().length < 3) next.agenda = 'Say what you want to cover.';
    if (link.trim() && !/^https:\/\/\S+$/.test(link.trim())) next.link = 'The link must start with https://';
    setErrors(next);
    if (Object.keys(next).length) return;
    propose.mutate(undefined, { onError: (err) => setErrors({ form: isApiError(err) ? err.message : 'Could not propose.' }) });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button disabled={Boolean(disabledReason)} title={disabledReason ?? undefined}>
          <CalendarPlus /> Propose a session
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Propose a session</DialogTitle>
          <DialogDescription>
            {first} gets a notification and can confirm or decline. It only counts as booked once {first} confirms.
            {mentorship.mode === 'ONE_OFF' && ' A one-off mentorship has a single agreed session.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
            <Field id="session-when" label="Date and time (IST)" error={errors.when}>
              <Input type="datetime-local" min={toIstInput(new Date())} value={when} onChange={(e) => setWhen(e.target.value)} />
            </Field>
            <div className="flex flex-col gap-2">
              <Label htmlFor="session-duration">Duration</Label>
              <Select value={duration} onValueChange={setDuration}>
                <SelectTrigger id="session-duration">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DURATIONS.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d} min
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <Field id="session-agenda" label="Agenda" error={errors.agenda}>
            <Textarea rows={3} maxLength={500} value={agenda} onChange={(e) => setAgenda(e.target.value)} placeholder="e.g. Funding options and application timeline" />
          </Field>
          <div className="-mt-2">
            <AiButton
              task="session-agenda"
              input={() => ({ mentorship_id: mentorship.id, duration_min: Number(duration) })}
              onResult={(out) => setAgenda(out.text.slice(0, 500))}
            >
              Suggest an agenda
            </AiButton>
          </div>
          <Field id="session-link" label="Meeting link" optional error={errors.link} hint="A Google Meet link. You can add it later.">
            <Input type="url" inputMode="url" placeholder="https://meet.google.com/…" value={link} onChange={(e) => setLink(e.target.value)} />
          </Field>
          {errors.form && <p className="text-sm font-medium text-destructive-text">{errors.form}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={propose.isPending}>
            {propose.isPending ? <Spinner /> : <CalendarPlus />}
            Send proposal
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
