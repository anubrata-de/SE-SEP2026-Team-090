import { createContext, useContext, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColDef, ICellRendererParams, IHeaderParams } from 'ag-grid-community';
import { Check, CircleCheck, CircleX, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { api } from '@/api';
import { DataGrid } from '@/components/DataGrid';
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { timeAgo } from '@/utils/format';
import { ROLE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import type { VerificationQueueItem } from '@/types';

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
  const reject = useAction(() => api.rejectUser(item.user.id, reason), {
    success: `${item.user.name} rejected`,
    onSuccess: onClose,
  });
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

/** What the queue's cells need from the page. Through context, so the columns stay the same between renders. */
interface Queue {
  selected: Set<number>;
  setSelected: (ids: Set<number>) => void;
  toggle: (id: number, on: boolean) => void;
  verify: (id: number) => void;
  verifying: boolean;
  reject: (item: VerificationQueueItem) => void;
}
const QueueContext = createContext<Queue | null>(null);
const useQueue = () => useContext(QueueContext)!;

function SelectAll({ api }: IHeaderParams<VerificationQueueItem>) {
  const { selected, setSelected } = useQueue();
  // The header doesn't re-render when the rows change (a tab, a search, a filter), so it listens for that itself.
  const [, setVersion] = useState(0);
  useEffect(() => {
    const changed = () => setVersion((v) => v + 1);
    api.addEventListener('modelUpdated', changed);
    return () => {
      if (!api.isDestroyed()) api.removeEventListener('modelUpdated', changed);
    };
  }, [api]);
  // The rows the grid shows after its search and filters, so "Select all" never picks hidden rows.
  const shown = () => {
    const ids: number[] = [];
    api.forEachNodeAfterFilterAndSort((node) => node.data && ids.push(node.data.user.id));
    return ids;
  };
  const ids = shown();
  return (
    <Checkbox
      aria-label="Select all"
      checked={ids.length > 0 && ids.every((id) => selected.has(id))}
      onCheckedChange={(v) => setSelected(v === true ? new Set(shown()) : new Set())}
    />
  );
}

function SelectOne({ data: item }: ICellRendererParams<VerificationQueueItem>) {
  const { selected, toggle } = useQueue();
  if (!item) return null;
  return <Checkbox aria-label={`Select ${item.user.name}`} checked={selected.has(item.user.id)} onCheckedChange={(v) => toggle(item.user.id, v === true)} />;
}

function NameWithBadge({ data: item }: ICellRendererParams<VerificationQueueItem>) {
  if (!item) return null;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {item.user.name}
      {item.resubmitted && (
        <Badge variant="default">
          <RotateCcw /> Resubmitted
        </Badge>
      )}
    </span>
  );
}

function DetailsToCheck({ data: item }: ICellRendererParams<VerificationQueueItem>) {
  if (!item) return null;
  return (
    <div className="py-1">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {item.user.role === 'STUDENT' && (
          <span className={item.iitm_email ? 'flex items-center gap-1 text-success' : 'flex items-center gap-1 text-destructive-text'}>
            {item.iitm_email ? <Check className="size-3.5" aria-hidden="true" /> : <CircleX className="size-3.5" aria-hidden="true" />}
            {item.iitm_email ? 'IITM email' : 'Not an IITM email'}
          </span>
        )}
        {item.details.join(' · ')}
      </span>
      {item.user.role === 'MENTOR' && (
        <span className="mt-1.5 inline-block rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Check against alumni records</span>
      )}
    </div>
  );
}

function Actions({ data: item }: ICellRendererParams<VerificationQueueItem>) {
  const { verify, verifying, reject } = useQueue();
  if (!item) return null;
  return (
    <span className="flex justify-end gap-2">
      <Button size="sm" onClick={() => verify(item.user.id)} disabled={verifying}>
        <Check /> Verify
      </Button>
      <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => reject(item)}>
        Reject
      </Button>
    </span>
  );
}

const COLUMNS: ColDef<VerificationQueueItem>[] = [
  {
    colId: 'select',
    headerName: 'Select',
    headerComponent: SelectAll,
    cellRenderer: SelectOne,
    lockVisible: true,
    sortable: false,
    filter: false,
    resizable: false,
    flex: 0,
    width: 64,
    minWidth: 64,
  },
  {
    colId: 'name',
    headerName: 'Name',
    valueGetter: ({ data }) => data?.user.name,
    cellRenderer: NameWithBadge,
    cellClass: 'font-semibold',
    lockVisible: true,
    filter: 'agTextColumnFilter',
    flex: 1.2,
    minWidth: 180,
  },
  {
    colId: 'account',
    headerName: 'Account',
    valueGetter: ({ data }) => data && ROLE_LABEL[data.user.role],
    filter: 'agTextColumnFilter',
    flex: 0,
    width: 140,
    minWidth: 120,
  },
  {
    colId: 'details',
    headerName: 'Details to check',
    valueGetter: ({ data }) => data && [data.iitm_email ? 'IITM email' : 'Not an IITM email', ...data.details].join(' '),
    cellRenderer: DetailsToCheck,
    cellClass: 'text-sm text-subtle',
    sortable: false,
    filter: 'agTextColumnFilter',
    flex: 2,
    minWidth: 260,
  },
  {
    colId: 'waiting',
    headerName: 'Waiting',
    field: 'submitted_at',
    // Up is the longest waiting first: the earliest sign-up.
    comparator: (a: string, b: string) => a.localeCompare(b),
    valueFormatter: ({ value }) => timeAgo(value as string).replace(' ago', ''),
    getQuickFilterText: ({ value }) => timeAgo(value as string),
    filter: false,
    flex: 0,
    width: 120,
    minWidth: 110,
    cellClass: 'whitespace-nowrap text-sm text-muted-foreground',
  },
  {
    colId: 'action',
    headerName: 'Action',
    cellRenderer: Actions,
    lockVisible: true,
    sortable: false,
    filter: false,
    resizable: false,
    flex: 0,
    width: 200,
    minWidth: 200,
    headerClass: 'justify-end',
  },
];

/** D-11: one queue for students and mentors; nobody sends or receives requests until verified. */
export function AdminVerificationPage() {
  useTitle('Verification queue');
  const [role, setRole] = useState<'ALL' | 'STUDENT' | 'MENTOR'>('ALL');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [rejecting, setRejecting] = useState<VerificationQueueItem | null>(null);
  const query = useQuery({
    queryKey: ['verification-queue', {}],
    queryFn: () => api.getVerificationQueue(),
  });
  const verify = useAction((id: number) => api.verifyUser(id), {
    success: 'Verified',
  });
  const verifyMany = useAction(
    async (ids: number[]) => {
      for (const id of ids) await api.verifyUser(id);
      return ids.length;
    },
    {
      success: (n) => `Verified ${n} account${n === 1 ? '' : 's'}`,
      onSuccess: () => setSelected(new Set()),
    },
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
              <div className="p-5">
                <QueueContext.Provider
                  value={{
                    selected,
                    setSelected,
                    toggle,
                    verify: (id) => verify.mutate(id),
                    verifying: verify.isPending,
                    reject: setRejecting,
                  }}
                >
                  <DataGrid
                    rows={items}
                    columns={COLUMNS}
                    label="Verification queue"
                    noun="accounts"
                    getRowId={(item) => String(item.user.id)}
                    storageKey="verification-queue"
                    showCount={false}
                  />
                </QueueContext.Provider>
              </div>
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
