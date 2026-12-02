import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  CalendarCheck,
  CalendarX,
  CheckCheck,
  CircleCheck,
  CircleX,
  Clock,
  HeartHandshake,
  Inbox,
  MessageSquare,
  Star,
  type LucideIcon,
} from 'lucide-react';
import { api } from '@/api';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { QueryView } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { timeAgo } from '@/utils/format';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import { cn } from '@/utils/cn';
import type { NotificationType } from '@/types';

const ICON: Record<NotificationType, LucideIcon> = {
  REQUEST_RECEIVED: Inbox,
  REQUEST_ACCEPTED: CircleCheck,
  REQUEST_DECLINED: CircleX,
  REQUEST_EXPIRED: Clock,
  REQUEST_REMINDER: Clock,
  SESSION_PROPOSED: CalendarCheck,
  SESSION_CONFIRMED: CalendarCheck,
  SESSION_DECLINED: CalendarX,
  SESSION_CANCELLED: CalendarX,
  FEEDBACK_OPEN: Star,
  MENTORSHIP_CHANGED: HeartHandshake,
  NEW_MESSAGE: MessageSquare,
  ACCOUNT_VERIFIED: CircleCheck,
  ACCOUNT_REJECTED: CircleX,
  INACTIVITY_NUDGE: Bell,
};

export function NotificationsPage() {
  useTitle('Notifications');
  const query = useQuery({ queryKey: ['notifications'], queryFn: () => api.listNotifications() });
  const markOne = useAction((id: number) => api.markNotificationRead(id));
  const markAll = useAction(() => api.markAllNotificationsRead(), { success: 'All caught up' });
  const unread = query.data?.filter((n) => !n.read_at).length ?? 0;

  return (
    <>
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : 'You are all caught up.'}
        actions={
          unread > 0 && (
            <Button variant="outline" onClick={() => markAll.mutate()} disabled={markAll.isPending}>
              <CheckCheck /> Mark all as read
            </Button>
          )
        }
      />
      <QueryView query={query}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState icon={Bell} title="No notifications yet" description="Requests, session updates and reminders will show up here." />
          ) : (
            <Card className="overflow-hidden">
              <ul>
                {items.map((n) => {
                  const Icon = ICON[n.type];
                  const body = (
                    <>
                      <span
                        className={cn(
                          'flex size-10 shrink-0 items-center justify-center rounded-full bg-background',
                          n.read_at ? 'text-muted-foreground shadow-neu-inset-xs' : 'text-primary shadow-neu-xs',
                        )}
                      >
                        <Icon className="size-5" aria-hidden="true" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className={cn('text-[15px]', n.read_at ? 'font-medium' : 'font-semibold')}>{n.title}</span>
                        {n.body && <span className="text-sm text-muted-foreground">{n.body}</span>}
                        <span className="text-[13px] text-muted-foreground">{timeAgo(n.created_at)}</span>
                      </span>
                      {!n.read_at && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                    </>
                  );
                  const className = 'flex w-full items-start gap-4 px-5 py-4 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none';
                  return (
                    <li key={n.id} className="border-b last:border-0">
                      {n.link ? (
                        <Link to={n.link} className={className} onClick={() => !n.read_at && markOne.mutate(n.id)}>
                          {body}
                        </Link>
                      ) : (
                        <button type="button" className={className} onClick={() => !n.read_at && markOne.mutate(n.id)}>
                          {body}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )
        }
      </QueryView>
    </>
  );
}
