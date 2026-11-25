import { useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, EllipsisVertical, Eye, EyeOff, Search, ShieldCheck, UserX, Users } from 'lucide-react';
import { api } from '@/api';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDate } from '@/utils/format';
import { ROLE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import type { AccountStatus, AdminUserRow, Role } from '@/types';

const ANY = 'any';
const PAGE_SIZE = 15;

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
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Name</TableHead>
                    <TableHead scope="col">Role</TableHead>
                    <TableHead scope="col">Verification</TableHead>
                    <TableHead scope="col">Account</TableHead>
                    <TableHead scope="col">Open reports</TableHead>
                    <TableHead scope="col">Joined</TableHead>
                    <TableHead scope="col" className="text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-semibold">
                        <span className="flex flex-wrap items-center gap-2">
                          {u.name}
                          {u.hidden && (
                            <Badge variant="neutral">
                              <EyeOff /> Hidden
                            </Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell>{ROLE_LABEL[u.role]}</TableCell>
                      <TableCell>{u.role !== 'ADMIN' && <StatusBadge kind="verification" status={u.verification_status} />}</TableCell>
                      <TableCell>
                        <StatusBadge kind="account" status={u.account_status} />
                      </TableCell>
                      <TableCell className="tabular-nums">{u.open_reports ? <Badge variant="warning">{u.open_reports}</Badge> : '0'}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatDate(u.created_at)}</TableCell>
                      <TableCell className="text-right">
                        {u.role !== 'ADMIN' && u.account_status !== 'DEACTIVATED' && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" aria-label={`Actions for ${u.name}`}>
                                <EllipsisVertical />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {u.account_status === 'ACTIVE' ? (
                                <DropdownMenuItem onSelect={() => setSuspending(u)} className="text-destructive-text focus:text-destructive-text">
                                  <UserX aria-hidden="true" /> Suspend account
                                </DropdownMenuItem>
                              ) : (
                                <DropdownMenuItem onSelect={() => reinstate.mutate(u.id)}>
                                  <ShieldCheck aria-hidden="true" /> Reinstate account
                                </DropdownMenuItem>
                              )}
                              {u.role === 'MENTOR' &&
                                (u.hidden ? (
                                  <DropdownMenuItem onSelect={() => unhide.mutate(u.id)}>
                                    <Eye aria-hidden="true" /> Show in search
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem onSelect={() => hide.mutate(u.id)}>
                                    <EyeOff aria-hidden="true" /> Hide from search
                                  </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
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
