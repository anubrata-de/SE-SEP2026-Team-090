import { useNavigate } from 'react-router';
import { Bell, LogOut, User } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth, useMe } from '@/context/AuthProvider';
import { profilePath } from '@/routes/guards';
import { PersonAvatar } from '@/components/PersonAvatar';
import { StatusBadge } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ROLE_LABEL } from '@/constants/labels';
import { cn } from '@/utils/cn';

export function UserMenu({ inverted }: { inverted?: boolean }) {
  const user = useMe();
  const { logout } = useAuth();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account menu for ${user.name}`}
        className={cn(
          'rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          inverted && 'focus-visible:ring-offset-ink',
        )}
      >
        <PersonAvatar name={user.name} src={user.avatar_url} tone={inverted ? 'muted' : 'ink'} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-1.5">
          <span className="font-semibold">{user.name}</span>
          <span className="truncate text-sm text-muted-foreground">{user.email}</span>
          <span className="flex flex-wrap gap-1.5">
            <Badge variant="neutral">{ROLE_LABEL[user.role]}</Badge>
            {user.role !== 'ADMIN' && <StatusBadge kind="verification" status={user.verification_status} />}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {user.role !== 'ADMIN' && (
          <DropdownMenuItem onSelect={() => navigate(profilePath(user))}>
            <User aria-hidden="true" /> Profile
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => navigate('/notifications')}>
          <Bell aria-hidden="true" /> Notifications
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            await logout();
            toast.success('Logged out');
            navigate('/login');
          }}
        >
          <LogOut aria-hidden="true" /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
