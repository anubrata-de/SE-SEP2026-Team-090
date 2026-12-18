import { createContext, useContext, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import { ChevronLeft, ChevronRight, EllipsisVertical, Eye, EyeOff, Search, ShieldCheck, UserX, Users } from 'lucide-react';
import { api } from '@/api';
import { DataGrid } from '@/components/DataGrid';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { QueryView } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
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
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatDate } from '@/utils/format';
import { ROLE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import type { AccountStatus, AdminUserRow, Role } from '@/types';

const ANY = 'any';
const PAGE_SIZE = 15;

/** The page's actions for a row's menu. Through context, so the columns stay the same between renders. */
interface UserActions {
  suspend: (user: AdminUserRow) => void;
  reinstate: (id: number) => void;
  hide: (id: number) => void;
  unhide: (id: number) => void;
}
const UserActionsContext = createContext<UserActions | null>(null);

function UserName({ data: u }: ICellRendererParams<AdminUserRow>) {
  if (!u) return null;
  return (
    <span className="flex flex-wrap items-center gap-2 font-semibold">
      {u.name}
      {u.hidden && (
        <Badge variant="neutral">
          <EyeOff /> Hidden
        </Badge>
      )}
    </span>
  );
}

function RowActions({ data: u }: ICellRendererParams<AdminUserRow>) {
  const actions = useContext(UserActionsContext)!;
  if (!u || u.role === 'ADMIN' || u.account_status === 'DEACTIVATED') return null;
  return (
    <span className="flex justify-end">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${u.name}`}>
            <EllipsisVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {u.account_status === 'ACTIVE' ? (
            <DropdownMenuItem onSelect={() => actions.suspend(u)} className="text-destructive-text focus:text-destructive-text">
              <UserX aria-hidden="true" /> Suspend account
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => actions.reinstate(u.id)}>
              <ShieldCheck aria-hidden="true" /> Reinstate account
            </DropdownMenuItem>
          )}
          {u.role === 'MENTOR' &&
            (u.hidden ? (
              <DropdownMenuItem onSelect={() => actions.unhide(u.id)}>
                <Eye aria-hidden="true" /> Show in search
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => actions.hide(u.id)}>
                <EyeOff aria-hidden="true" /> Hide from search
              </DropdownMenuItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}

const USER_COLUMNS: ColDef<AdminUserRow>[] = [
  { colId: 'name', headerName: 'Name', cellRenderer: UserName, lockVisible: true, flex: 2, minWidth: 200 },
  { colId: 'role', headerName: 'Role', valueGetter: ({ data }) => data && ROLE_LABEL[data.role] },
  {
    colId: 'verification',
    headerName: 'Verification',
    minWidth: 190,
    cellRenderer: ({ data: u }: ICellRendererParams<AdminUserRow>) => (u && u.role !== 'ADMIN' ? <StatusBadge kind="verification" status={u.verification_status} /> : null),
  },
  {
    colId: 'account',
    headerName: 'Account',
    cellRenderer: ({ data: u }: ICellRendererParams<AdminUserRow>) => (u ? <StatusBadge kind="account" status={u.account_status} /> : null),
  },
  {
    colId: 'reports',
    headerName: 'Open reports',
    cellClass: 'tabular-nums',
    cellRenderer: ({ data: u }: ICellRendererParams<AdminUserRow>) => (u ? <>{u.open_reports ? <Badge variant="warning">{u.open_reports}</Badge> : '0'}</> : null),
  },
  { colId: 'joined', headerName: 'Joined', valueGetter: ({ data }) => data && formatDate(data.created_at), cellClass: 'text-sm text-muted-foreground' },
  { colId: 'actions', headerName: 'Actions', cellRenderer: RowActions, lockVisible: true, minWidth: 90, maxWidth: 110, resizable: false },
];

/** R10: suspension cancels pending requests and suspends open mentorships; hiding removes a mentor from search. */
export function AdminUsersPage() {
  useTitle('Users');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<string>(ANY);
  const [status, setStatus] = useState<string>(ANY);
  const [page, setPage] = useState(1);
  const [suspending, setSuspending] = useState<AdminUserRow | null>(null);
  const params = {
    q: search || undefined,
    role: role === ANY ? undefined : (role as Role),
    account_status: status === ANY ? undefined : (status as AccountStatus),
    page,
    page_size: PAGE_SIZE,
  };
  const query = useQuery({ queryKey: ['users', params], queryFn: () => api.listUsers(params), placeholderData: keepPreviousData });
  const suspend = useAction((id: number) => api.suspendUser(id), { success: 'Account suspended' });
  const reinstate = useAction((id: number) => api.reinstateUser(id), { success: 'Account reinstated' });
  const hide = useAction((id: number) => api.hideProfile(id), { success: 'Hidden from search' });
  const unhide = useAction((id: number) => api.unhideProfile(id), { success: 'Visible in search again' });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSearch(q.trim());
    setPage(1);
  };
  const pages = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHeader title="Users" description="Suspend or reinstate accounts, and hide mentor profiles from search. Contact details are never shown." />
      <Card className="flex flex-wrap items-end gap-4 p-5">
        <form role="search" onSubmit={submit} className="flex min-w-[240px] flex-1 flex-col gap-2">
          <Label htmlFor="user-q">Search by name</Label>
          <div className="flex gap-2">
            <Input id="user-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
            <Button type="submit" variant="outline" size="icon" aria-label="Search">
              <Search />
            </Button>
          </div>
        </form>
        <div className="flex w-[180px] flex-col gap-2">
          <Label htmlFor="user-role">Role</Label>
          <Select value={role} onValueChange={(v) => (setRole(v), setPage(1))}>
            <SelectTrigger id="user-role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any role</SelectItem>
              <SelectItem value="STUDENT">Students</SelectItem>
              <SelectItem value="MENTOR">Mentors</SelectItem>
              <SelectItem value="ADMIN">Admins</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex w-[180px] flex-col gap-2">
          <Label htmlFor="user-status">Account</Label>
          <Select value={status} onValueChange={(v) => (setStatus(v), setPage(1))}>
            <SelectTrigger id="user-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any status</SelectItem>
              <SelectItem value="ACTIVE">Active</SelectItem>
              <SelectItem value="SUSPENDED">Suspended</SelectItem>
              <SelectItem value="DEACTIVATED">Deactivated</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Card>

      <QueryView query={query}>
        {(data) =>
          data.items.length === 0 ? (
            <EmptyState icon={Users} title="No users match" />
          ) : (
            <Card className="overflow-hidden">
              <div className="p-5">
                <UserActionsContext.Provider value={{ suspend: setSuspending, reinstate: reinstate.mutate, hide: hide.mutate, unhide: unhide.mutate }}>
                  <DataGrid rows={data.items} columns={USER_COLUMNS} label="Users" noun="users" getRowId={(u) => String(u.id)} storageKey="users" serverSide />
                </UserActionsContext.Provider>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 text-sm text-muted-foreground">
                <span>
                  {data.total} user{data.total === 1 ? '' : 's'} · page {data.page} of {pages}
                </span>
                <span className="flex gap-2">
                  <Button variant="outline" size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    <ChevronLeft />
                  </Button>
                  <Button variant="outline" size="sm" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                    <ChevronRight />
                  </Button>
                </span>
              </div>
            </Card>
          )
        }
      </QueryView>

      <AlertDialog open={Boolean(suspending)} onOpenChange={(o) => !o && setSuspending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Suspend {suspending?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Their pending requests are cancelled and their active or paused mentorships are suspended (R10). Pending session proposals are
              kept. You can reinstate the account later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={() => suspending && suspend.mutate(suspending.id)}>
              Suspend
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
