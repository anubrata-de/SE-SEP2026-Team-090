import { AiPanel } from '@/components/Ai';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Flag, HeartHandshake, Lock } from 'lucide-react';
import { api } from '@/api';
import { ConfirmButton } from '@/components/ConfirmButton';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { QueryView, Spinner } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatDate, timeAgo } from '@/utils/format';
import { ADMIN_ACTION_LABEL, ROLE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import { ADMIN_ACTIONS, type AdminAction, type Report, type Urgency } from '@/types';

/** The admin allowlist for a mentorship: status and agreed-session count only (R9, D-12). */
function MentorshipControls({ mentorshipId, open }: { mentorshipId: number; open: boolean }) {
  const view = useQuery({ queryKey: ['admin-mentorship', mentorshipId], queryFn: () => api.getMentorshipAsAdmin(mentorshipId) });
  const suspend = useAction(() => api.suspendMentorshipAsAdmin(mentorshipId), { success: 'Mentorship suspended' });
  const reinstate = useAction(() => api.reinstateMentorshipAsAdmin(mentorshipId), { success: 'Mentorship reinstated' });
  const end = useAction(() => api.endMentorshipAsAdmin(mentorshipId, 'Ended by an admin after a safety report'), { success: 'Mentorship ended' });
  if (!view.data) return <Skeleton className="h-12 w-full" />;
  const status = view.data.mentorship_status;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 shadow-neu-inset-sm">
      <span className="flex flex-wrap items-center gap-2 text-sm">
        <HeartHandshake className="size-4 text-muted-foreground" aria-hidden="true" />
        Mentorship #{mentorshipId}
        <StatusBadge kind="mentorship" status={status} />
        <span className="text-muted-foreground">
          {view.data.agreed_session_count} agreed session{view.data.agreed_session_count === 1 ? '' : 's'}
        </span>
      </span>
      {open && (
        <span className="flex flex-wrap gap-2">
          {(status === 'ACTIVE' || status === 'PAUSED') && (
            <ConfirmButton
              size="sm"
              variant="outline"
              title="Suspend this mentorship?"
              description="Messages and bookings pause for both participants while you review. Pending proposals are kept."
              confirmLabel="Suspend"
              pending={suspend.isPending}
              onConfirm={() => suspend.mutate()}
            >
              Suspend mentorship
            </ConfirmButton>
          )}
          {status === 'SUSPENDED' && (
            <>
              <Button size="sm" variant="outline" onClick={() => reinstate.mutate()} disabled={reinstate.isPending}>
                Reinstate
              </Button>
              <ConfirmButton
                size="sm"
                variant="ghost"
                title="End this mentorship?"
                description="Both participants are told it ended. The thread becomes read-only. This can't be undone."
                confirmLabel="End mentorship"
                destructive
                pending={end.isPending}
                onConfirm={() => end.mutate()}
              >
                End
              </ConfirmButton>
            </>
          )}
        </span>
      )}
    </div>
  );
}

const URGENCY_LABEL: Record<Urgency, string> = { HIGH: 'High urgency', MEDIUM: 'Medium urgency', LOW: 'Low urgency' };
const URGENCY_BADGE = { HIGH: 'destructive', MEDIUM: 'warning', LOW: 'neutral' } as const;

function ReportCard({ report }: { report: Report }) {
  const [action, setAction] = useState<AdminAction>('WARNING');
  const resolve = useAction(() => api.resolveReport(report.id, { action }), {
    success: `Report resolved: ${ADMIN_ACTION_LABEL[action].toLowerCase()}`,
  });
  const open = report.status === 'OPEN';
  return (
    <Card className="flex flex-col gap-4 px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex flex-wrap items-center gap-2 text-[15px]">
          <strong>{report.reporter.name}</strong>
          <span className="text-muted-foreground">({ROLE_LABEL[report.reporter.role]})</span>
          <ArrowRight className="size-4 text-muted-foreground" aria-label="reported" />
          <strong>{report.reported.name}</strong>
          <span className="text-muted-foreground">({ROLE_LABEL[report.reported.role]})</span>
          {report.reported.account_status !== 'ACTIVE' && <StatusBadge kind="account" status={report.reported.account_status} />}
        </span>
        <span className="flex items-center gap-2">
          <StatusBadge kind="report" status={report.status} />
          <span className="text-sm text-muted-foreground">{timeAgo(report.created_at)}</span>
        </span>
      </div>
      <blockquote className="border-l-2 border-primary-border pl-4 text-base leading-relaxed">{report.reason}</blockquote>
      {open && (
        <AiPanel
          task="admin/report-triage"
          input={() => ({ report_id: report.id })}
          label="How urgent is this?"
          title="Triage"
          render={(out) => (
            <span className="flex flex-col gap-1">
              <span>
                <Badge variant={URGENCY_BADGE[out.urgency]}>{URGENCY_LABEL[out.urgency]}</Badge>
              </span>
              <span>{out.summary}</span>
              <span className="text-subtle">{out.reason}</span>
            </span>
          )}
        />
      )}
      {report.mentorship_id && <MentorshipControls mentorshipId={report.mentorship_id} open={open} />}
      {open ? (
        <div className="flex flex-wrap items-end gap-3 border-t pt-4">
          <div className="flex w-[200px] flex-col gap-2">
            <Label htmlFor={`action-${report.id}`}>Action taken</Label>
            <Select value={action} onValueChange={(v) => setAction(v as AdminAction)}>
              <SelectTrigger id={`action-${report.id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ADMIN_ACTIONS.map((a) => (
                  <SelectItem key={a} value={a}>
                    {ADMIN_ACTION_LABEL[a]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={() => resolve.mutate()} disabled={resolve.isPending}>
            {resolve.isPending && <Spinner />}
            Resolve report
          </Button>
          {action === 'SUSPENSION' && (
            <span className="basis-full text-sm text-warning">
              Suspends {report.reported.name}'s account: their pending requests are cancelled and their mentorships suspended (R10).
            </span>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Resolved {report.resolved_at ? formatDate(report.resolved_at) : ''} by {report.resolved_by?.name ?? 'an admin'} ·{' '}
          <Badge variant="neutral">{report.admin_action ? ADMIN_ACTION_LABEL[report.admin_action] : 'No action'}</Badge>
        </p>
      )}
    </Card>
  );
}

export function AdminReportsPage() {
  useTitle('Safety reports');
  const query = useQuery({ queryKey: ['reports', {}], queryFn: () => api.listReports() });
  return (
    <>
      <PageHeader title="Safety reports" description="Resolve each report with the action taken. Every resolution is written to the audit log." />
      <Alert variant="info">
        <Lock aria-hidden="true" />
        <span>Reports carry the reporter's written description only. Messages and notes are never attached or visible to admins (D-12).</span>
      </Alert>
      <QueryView query={query}>
        {(reports) => {
          const open = reports.filter((r) => r.status === 'OPEN');
          const resolved = reports.filter((r) => r.status === 'RESOLVED');
          return (
            <Tabs defaultValue="open">
              <TabsList aria-label="Filter reports">
                <TabsTrigger value="open">Open · {open.length}</TabsTrigger>
                <TabsTrigger value="resolved">Resolved · {resolved.length}</TabsTrigger>
              </TabsList>
              <TabsContent value="open" className="flex flex-col gap-4">
                {open.length ? open.map((r) => <ReportCard key={r.id} report={r} />) : <EmptyState icon={Flag} title="No open reports" />}
              </TabsContent>
              <TabsContent value="resolved" className="flex flex-col gap-4">
                {resolved.length ? resolved.map((r) => <ReportCard key={r.id} report={r} />) : <EmptyState icon={Flag} title="No resolved reports yet" />}
              </TabsContent>
            </Tabs>
          );
        }}
      </QueryView>
    </>
  );
}
