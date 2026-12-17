import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { AiButton, AiList } from '@/components/Ai';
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
import { DECLINE_REASONS, type DeclineReason, type MentoringRequest, type Referral } from '@/types';

const NONE = 'none';

/** Decline with a reason the student sees, optionally suggesting another mentor (US-05, D-03). */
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
  const [referred, setReferred] = useState(NONE);
  const [error, setError] = useState<string | null>(null);
  const [picks, setPicks] = useState<Referral[] | null>(null);
  // The dialog stays mounted while closed, so start each opening afresh. Otherwise "Refer"
  // keeps the reason from the first render ("No time right now"), and a mentor picked in a
  // cancelled referral would be sent with a later plain decline.
  useEffect(() => {
    if (!open) return;
    setReason(refer ? 'OUTSIDE_EXPERIENCE' : 'NO_TIME');
    setNote('');
    setReferred(NONE);
    setError(null);
    setPicks(null);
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
        referred_mentor_id: referred === NONE ? null : Number(referred),
      }),
    {
      success: referred === NONE ? `Declined ${first}'s request` : `Declined and suggested another mentor to ${first}`,
      onSuccess: () => onOpenChange(false),
    },
  );
  const submit = () => {
    if (refer && referred === NONE) {
      setError('Choose a mentor to suggest.');
      return;
    }
    setError(null);
    decline.mutate();
  };
  const options = (mentors.data?.items ?? []).filter((m) => m.availability === 'OPEN');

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
          <div className="flex flex-col gap-2">
            <Label htmlFor="decline-refer">Suggest another mentor{refer ? '' : ' (optional)'}</Label>
            <Select value={referred} onValueChange={setReferred}>
              <SelectTrigger id="decline-refer" aria-invalid={error ? true : undefined}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No suggestion</SelectItem>
                {options.map((m) => (
                  <SelectItem key={m.id} value={String(m.id)}>
                    {m.name} · {m.pathways.map((t) => t.name).join(', ')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-sm text-muted-foreground">
              Mentors on the {request.decision.name} pathway with a free place.
            </span>
            <div>
              <AiButton
                task="referral"
                input={() => ({ request_id: request.id })}
                onResult={(out) => {
                  setPicks(out.suggestions);
                  if (out.suggestions[0]) setReferred(String(out.suggestions[0].mentor_id));
                }}
              >
                Who fits best?
              </AiButton>
            </div>
            {picks && (
              <div className="rounded-lg border border-ai/30 bg-ai/5 p-2 text-sm">
                {picks.length ? (
                  <AiList items={picks.map((p) => `${p.name}: ${p.reason}`)} />
                ) : (
                  <p className="text-muted-foreground">No mentor on this pathway has a free place right now.</p>
                )}
              </div>
            )}
            {error && <span className="text-sm font-medium text-destructive-text">{error}</span>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="decline-note">
              A short note <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea id="decline-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
            <div>
              <AiButton
                task="decline-note"
                input={() => ({ request_id: request.id, reason, referred_mentor_id: referred === NONE ? null : Number(referred) })}
                onResult={(out) => setNote(out.text)}
              >
                Write a kind note
              </AiButton>
            </div>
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
