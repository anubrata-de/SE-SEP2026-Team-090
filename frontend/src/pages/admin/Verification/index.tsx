import { AiButton } from '@/components/Ai';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, CircleCheck, CircleX, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { api } from '@/api';
import { EmptyState } from '@/components/EmptyState';
import { Field } from '@/components/Field';
import { PageHeader } from '@/components/PageHeader';
import { QueryView, Spinner } from '@/components/QueryState';
import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { timeAgo } from '@/utils/format';
import { ROLE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import type { Checklist, VerificationQueueItem } from '@/types';

const REASONS = {
  STUDENT: ["The email isn't an IITM BS student address", "The level or graduation year doesn't match our records", 'Other'],
  MENTOR: ["Couldn't confirm graduation", "Details don't match our records", 'Other'],
} as const;

function RejectDialog({ item, onClose }: { item: VerificationQueueItem; onClose: () => void }) {
  const role = item.user.role === 'MENTOR' ? 'MENTOR' : 'STUDENT';
  const [choice, setChoice] = useState<string>(REASONS[role][0]);
  const [other, setOther] = useState('');
  const [error, setError] = useState<string | null>(null);
  const first = item.user.name.split(' ')[0];
  const reason = choice === 'Other' ? other.trim() : choice;
  const reject = useAction(() => api.rejectUser(item.user.id, reason), { success: `${item.user.name} rejected`, onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reject {item.user.name}?</DialogTitle>
          <DialogDescription>
            {first} sees the reason, can edit their details and resubmit. Every decision is recorded in the audit log.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="reject-reason">Reason ({first} will see this)</Label>
            <Select value={choice} onValueChange={setChoice}>
              <SelectTrigger id="reject-reason">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REASONS[role].map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {choice === 'Other' && (
            <Field id="reject-other" label="Describe the reason" error={error}>
              <Input value={other} onChange={(e) => setOther(e.target.value)} maxLength={300} />
            </Field>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={reject.isPending}
            onClick={() => {
              if (reason.length < 5) return setError('Give a reason of at least 5 characters.');
              reject.mutate();
            }}
          >
            {reject.isPending ? <Spinner /> : <X />} Reject
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** D-11: one queue for students and mentors; nobody sends or receives requests until verified. */
export function AdminVerificationPage() {
  useTitle('Verification queue');
  const [role, setRole] = useState<'ALL' | 'STUDENT' | 'MENTOR'>('ALL');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [rejecting, setRejecting] = useState<VerificationQueueItem | null>(null);
  const query = useQuery({ queryKey: ['verification-queue', {}], queryFn: () => api.getVerificationQueue() });
  const verify = useAction((id: number) => api.verifyUser(id), { success: 'Verified' });
  const verifyMany = useAction(
    async (ids: number[]) => {
      for (const id of ids) await api.verifyUser(id);
      return ids.length;
    },
    { success: (n) => `Verified ${n} account${n === 1 ? '' : 's'}`, onSuccess: () => setSelected(new Set()) },
  );

  const all = query.data ?? [];
  const items = role === 'ALL' ? all : all.filter((i) => i.user.role === role);
  const students = all.filter((i) => i.user.role === 'STUDENT').length;
  const oldest = all[0];
  const toggle = (id: number, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const allChecked = items.length > 0 && items.every((i) => selected.has(i.user.id));

  return (
    <>
      <PageHeader title="Verification queue" description="New students and mentors can't send or receive requests until an admin verifies them." />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Students waiting" value={query.data ? students : '–'} />
        <StatCard label="Mentors waiting" value={query.data ? all.length - students : '–'} />
        <StatCard label="Oldest waiting" value={oldest ? timeAgo(oldest.submitted_at).replace(' ago', '') : '–'} />
      </div>
      <QueryView query={query}>
        {() =>
          all.length === 0 ? (
            <EmptyState icon={CircleCheck} title="The queue is empty" description="Everyone who signed up has been checked." />
          ) : (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
                <Tabs value={role} onValueChange={(v) => setRole(v as typeof role)}>
                  <TabsList aria-label="Filter by account type">
                    <TabsTrigger value="ALL">All · {all.length}</TabsTrigger>
                    <TabsTrigger value="STUDENT">Students · {students}</TabsTrigger>
                    <TabsTrigger value="MENTOR">Mentors · {all.length - students}</TabsTrigger>
                  </TabsList>
                </Tabs>
                <Button onClick={() => verifyMany.mutate([...selected])} disabled={selected.size === 0 || verifyMany.isPending}>
                  {verifyMany.isPending ? <Spinner /> : <ShieldCheck />}
                  Verify {selected.size || ''} selected
                </Button>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col" className="w-12">
                      <Checkbox
                        aria-label="Select all"
                        checked={allChecked}
                        onCheckedChange={(v) => setSelected(v === true ? new Set(items.map((i) => i.user.id)) : new Set())}
                      />
                    </TableHead>
                    <TableHead scope="col">Name</TableHead>
                    <TableHead scope="col">Account</TableHead>
                    <TableHead scope="col">Details to check</TableHead>
                    <TableHead scope="col">Waiting</TableHead>
                    <TableHead scope="col" className="text-right">
                      Action
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.user.id} data-state={selected.has(item.user.id) ? 'selected' : undefined}>
                      <TableCell>
                        <Checkbox
                          aria-label={`Select ${item.user.name}`}
                          checked={selected.has(item.user.id)}
                          onCheckedChange={(v) => toggle(item.user.id, v === true)}
                        />
                      </TableCell>
                      <TableCell className="font-semibold">
                        <span className="flex flex-wrap items-center gap-2">
                          {item.user.name}
                          {item.resubmitted && (
                            <Badge variant="default">
                              <RotateCcw /> Resubmitted
                            </Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell>{ROLE_LABEL[item.user.role]}</TableCell>
                      <TableCell className="min-w-[260px] text-sm text-subtle">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {item.user.role === 'STUDENT' && (
                            <span className={item.iitm_email ? 'flex items-center gap-1 text-success' : 'flex items-center gap-1 text-destructive-text'}>
                              {item.iitm_email ? <Check className="size-3.5" aria-hidden="true" /> : <CircleX className="size-3.5" aria-hidden="true" />}
                              {item.iitm_email ? 'IITM email' : 'Not an IITM email'}
                            </span>
                          )}
                          {item.details.join(' · ')}
                        </span>
                        {item.user.role === 'MENTOR' && <span className="mt-1 block text-[13px] text-muted-foreground">Check against alumni records.</span>}
                        <AiCheck userId={item.user.id} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{timeAgo(item.submitted_at).replace(' ago', '')}</TableCell>
                      <TableCell>
                        <span className="flex justify-end gap-2">
                          <Button size="sm" onClick={() => verify.mutate(item.user.id)} disabled={verify.isPending}>
                            <Check /> Verify
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setRejecting(item)}>
                            Reject
                          </Button>
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="border-t px-5 py-3 text-sm text-muted-foreground">
                Showing {items.length} of {all.length} · oldest first. Admins never see full email addresses here.
              </p>
            </Card>
          )
        }
      </QueryView>
      {rejecting && <RejectDialog item={rejecting} onClose={() => setRejecting(null)} />}
    </>
  );
}

/** An AI read of a profile waiting for verification: what looks complete and what to double-check. */
function AiCheck({ userId }: { userId: number }) {
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  return (
    <span className="mt-2 flex flex-col gap-1">
      <span>
        <AiButton task="admin/verification-check" input={() => ({ user_id: userId })} onResult={setChecklist} className="h-7 px-2 text-xs">
          Check with AI
        </AiButton>
      </span>
      {checklist && (
        <span className="rounded-md bg-ai/5 p-2 text-[13px] text-foreground">
          {checklist.summary}
          {checklist.checks.length > 0 && (
            <ul className="mt-1 list-disc pl-4">
              {checklist.checks.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
        </span>
      )}
    </span>
  );
}
