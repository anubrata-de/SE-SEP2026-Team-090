import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { Spinner } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { DECLINE_REASON_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { RULES } from '@/constants/rules';
import { ReferralSuggestions } from '@/pages/mentor/Inbox/components/ReferralSuggestions';
import { DECLINE_REASONS, type DeclineReason, type MentoringRequest } from '@/types';

/** Decline with a reason the student sees, suggesting another mentor (US-05, D-03). A suggestion is required while there's anyone to suggest. */
export function DeclineDialog({
  request,
  refer,
  open,
  onOpenChange,
}: {
  request: MentoringRequest;
  refer: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const first = request.student.name.split(' ')[0];
  const [reason, setReason] = useState<DeclineReason>(refer ? 'OUTSIDE_EXPERIENCE' : 'NO_TIME');
  const [note, setNote] = useState('');
  const [referred, setReferred] = useState('');
  const [error, setError] = useState<string | null>(null);
  // The dialog stays mounted while closed, so start each opening afresh. Otherwise "Refer"
  // keeps the reason from the first render ("No time right now"), and a mentor picked in a
  // cancelled referral would be sent with a later plain decline.
  useEffect(() => {
    if (!open) return;
    setReason(refer ? 'OUTSIDE_EXPERIENCE' : 'NO_TIME');
    setNote('');
    setReferred('');
    setError(null);
  }, [open, refer]);
  const mentors = useQuery({
    queryKey: ['mentors', { referral: request.decision.id }],
    queryFn: () => api.listMentors({ pathway: request.decision.id, sort: 'free', page_size: 50 }),
    enabled: open,
  });
  const decline = useAction(
    () =>
      api.declineRequest(request.id, {
        reason,
        note: note.trim() || undefined,
        referred_mentor_id: referred ? Number(referred) : null,
      }),
    {
      success: referred ? `Declined and suggested another mentor to ${first}` : `Declined ${first}'s request`,
      onSuccess: () => onOpenChange(false),
    },
  );
  const suggestions = useQuery({
    queryKey: ['requests', request.id, 'referrals'],
    queryFn: () => api.getReferralSuggestions(request.id),
    enabled: open && !decline.isPending, // Once it's declined there's nothing left to refer.
  });
  const pick = (value: string) => {
    setReferred(value);
    setError(null);
  };
  const suggested = suggestions.data ?? [];
  const picked = suggested.find((m) => String(m.id) === referred);
  // The suggested mentors are already above, so the list holds only the others.
  const others = (mentors.data?.items ?? []).filter((m) => m.availability === 'OPEN' && !suggested.some((s) => s.id === m.id));
  // With no one to suggest, a decline can still go through, or the student would wait for the request to expire.
  const noOne = mentors.isFetched && suggestions.isFetched && !suggested.length && !others.length;
  const submit = () => {
    if (!referred && (refer || !noOne)) {
      setError('Choose a mentor to suggest.');
      return;
    }
    setError(null);
    decline.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{refer ? `Refer ${first} to another mentor` : `Decline ${first}'s request`}</DialogTitle>
          <DialogDescription>
            {first} sees the reason and any mentor you suggest. They won't be able to ask you again for {RULES.cooldownDays} days.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Label htmlFor="decline-reason">Reason ({first} will see this)</Label>
            <Select value={reason} onValueChange={(v) => setReason(v as DeclineReason)}>
              <SelectTrigger id="decline-reason">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DECLINE_REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {DECLINE_REASON_LABEL[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <ReferralSuggestions
            student={first}
            mentors={suggested}
            loading={suggestions.isLoading}
            selected={referred ? Number(referred) : null}
            onSelect={(id) => pick(id === null ? '' : String(id))}
          />
          <div className="flex flex-col gap-2">
            <Label htmlFor="decline-refer">Suggest another mentor</Label>
            <Select value={picked ? '' : referred} onValueChange={pick}>
              <SelectTrigger id="decline-refer" aria-required={!noOne} disabled={!others.length} aria-invalid={error ? true : undefined}>
                <SelectValue placeholder={picked ? `${picked.name}, picked above` : 'Choose a mentor'} />
              </SelectTrigger>
              <SelectContent>
                {others.map((m) => (
                  <SelectItem key={m.id} value={String(m.id)}>
                    {m.name} · {m.pathways.map((t) => t.name).join(', ')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-sm text-muted-foreground">
              {noOne
                ? 'No other mentor to suggest right now. You can still decline without one.'
                : `${suggested.length ? 'Pick one above, or choose from the other mentors' : 'Mentors'} on the ${request.decision.name} pathway with a free place.`}
            </span>
            {error && <span className="text-sm font-medium text-destructive-text">{error}</span>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="decline-note">
              A short note <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea id="decline-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant={refer ? 'default' : 'destructive'} onClick={submit} disabled={decline.isPending}>
            {decline.isPending && <Spinner />}
            {refer ? 'Decline and refer' : 'Decline request'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
