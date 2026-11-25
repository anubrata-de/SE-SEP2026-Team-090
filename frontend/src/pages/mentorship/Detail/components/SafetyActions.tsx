import { useState } from 'react';
import { Ban, EllipsisVertical, Flag, ShieldCheck } from 'lucide-react';
import { api } from '@/api';
import { Field } from '@/components/Field';
import { Spinner } from '@/components/QueryState';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { useAction } from '@/cachingClient/query';
import type { Mentorship, PersonSummary } from '@/types';

/** Report (written description only, D-12) and block/unblock the other participant. */
export function SafetyActions({ mentorship, other }: { mentorship: Mentorship; other: PersonSummary }) {
  const first = other.name.split(' ')[0];
  const [dialog, setDialog] = useState<'report' | 'block' | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const report = useAction(() => api.createReport({ reported_user_id: other.id, mentorship_id: mentorship.id, reason: reason.trim() }), {
    success: 'Report sent. An admin will review it.',
    onSuccess: () => {
      setDialog(null);
      setReason('');
    },
  });
  const block = useAction(() => api.blockUser(other.id), { success: `${first} is blocked` });
  const unblock = useAction(() => api.unblockUser(other.id), { success: `${first} is unblocked` });

  const submitReport = () => {
    if (reason.trim().length < 20) {
      setError('Describe what happened in at least 20 characters.');
      return;
    }
    setError(null);
    report.mutate();
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label="Safety options">
            <EllipsisVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog('report')}>
            <Flag aria-hidden="true" /> Report {first}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {mentorship.blocked_by_me ? (
            <DropdownMenuItem onSelect={() => unblock.mutate()} disabled={unblock.isPending}>
              <ShieldCheck aria-hidden="true" /> Unblock {first}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => setDialog('block')} className="text-destructive-text focus:text-destructive-text">
              <Ban aria-hidden="true" /> Block {first}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === 'report'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report {other.name}</DialogTitle>
            <DialogDescription>
              Describe what happened. Admins read your description only. Your messages are never attached or shown to them.
            </DialogDescription>
          </DialogHeader>
          <Field id="report-reason" label="What happened?" error={error} hint="At least 20 characters. Include dates if you can.">
            <Textarea rows={5} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={submitReport} disabled={report.isPending}>
              {report.isPending ? <Spinner /> : <Flag />}
              Send report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={dialog === 'block'} onOpenChange={(o) => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Block {first}?</AlertDialogTitle>
            <AlertDialogDescription>
              Neither of you can send messages or book sessions in this mentorship while the block is on. {first} isn't told. You can
              unblock at any time, and you can also report them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={() => block.mutate()}>
              Block {first}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
