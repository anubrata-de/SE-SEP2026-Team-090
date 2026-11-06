import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { api } from '@/api';
import { cn } from '@/lib/utils';

export function NotificationBell({ inverted }: { inverted?: boolean }) {
  const notifications = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.listNotifications(),
    refetchInterval: 30_000,
  });
  const unread = notifications.data?.filter((n) => !n.read_at).length ?? 0;
  return (
    <Link
      to="/notifications"
      aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      className={cn(
        'relative flex size-11 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        inverted
          ? 'border-subtle bg-transparent text-primary-foreground hover:bg-subtle'
          : 'border-border bg-card text-subtle hover:bg-muted',
      )}
    >
      <Bell className="size-5" aria-hidden="true" />
      {unread > 0 && (
        <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-xs font-bold text-destructive-foreground">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </Link>
  );
}
