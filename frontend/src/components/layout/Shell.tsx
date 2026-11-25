import { Link, NavLink, Outlet } from 'react-router';
import { Menu } from 'lucide-react';
import { useMe } from '@/context/AuthProvider';
import { homePath } from '@/routes/guards';
import { Logo } from '@/components/Logo';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/utils/cn';
import { DemoFooter } from '@/components/layout/DemoFooter';
import { NotificationBell } from '@/components/layout/NotificationBell';
import { UserMenu } from '@/components/layout/UserMenu';
import { navFor, type NavItem } from '@/components/layout/nav';
import { useNavBadges } from '@/components/layout/useNavBadges';

function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only z-50 rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
    >
      Skip to content
    </a>
  );
}

function MobileNav({ items, badges, inverted }: { items: NavItem[]; badges: Record<string, number | undefined>; inverted?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Open menu"
        className={cn(
          'flex size-11 items-center justify-center rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden',
          inverted ? 'border-subtle text-primary-foreground' : 'bg-card text-subtle',
        )}
      >
        <Menu className="size-5" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        {items.map((item) => {
          const count = item.badgeKey ? badges[item.badgeKey] : undefined;
          return (
            <DropdownMenuItem key={item.to} asChild>
              <NavLink to={item.to} end={item.end}>
                <item.icon aria-hidden="true" />
                <span className="flex-1">{item.label}</span>
                {count ? <Badge variant="solid">{count}</Badge> : null}
              </NavLink>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DesktopNav({ items, badges, inverted }: { items: NavItem[]; badges: Record<string, number | undefined>; inverted?: boolean }) {
  return (
    <nav aria-label="Main" className="hidden flex-1 flex-wrap items-center gap-1 lg:flex">
      {items.map((item) => {
        const count = item.badgeKey ? badges[item.badgeKey] : undefined;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'inline-flex h-10 items-center gap-2 rounded-lg px-3.5 text-[15px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                inverted
                  ? isActive
                    ? 'bg-primary-foreground font-semibold text-ink'
                    : 'font-medium text-ink-muted hover:bg-subtle hover:text-primary-foreground'
                  : isActive
                    ? 'bg-primary-soft font-semibold text-primary-hover'
                    : 'font-medium text-subtle hover:bg-muted hover:text-foreground',
              )
            }
          >
            {item.label}
            {count ? (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-xs font-bold',
                  inverted ? 'bg-primary-tint text-ink' : 'bg-primary text-primary-foreground',
                )}
              >
                {count}
              </span>
            ) : null}
          </NavLink>
        );
      })}
    </nav>
  );
}

/** Header, main area and footer for every logged-in page. Admins get the dark header. */
export function Shell() {
  const user = useMe();
  const items = navFor(user);
  const badges = useNavBadges(user);
  const admin = user.role === 'ADMIN';
  return (
    <div className="flex min-h-screen flex-col">
      <SkipLink />
      <header className={cn('sticky top-0 z-40 border-b', admin ? 'border-ink bg-ink text-primary-foreground' : 'bg-card')}>
        <div className="container flex min-h-16 items-center gap-3 py-2 lg:gap-8">
          <MobileNav items={items} badges={badges} inverted={admin} />
          <Link
            to={homePath(user)}
            className="flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Logo inverted={admin} />
            {admin && <Badge className="rounded-md bg-primary-tint text-ink">Admin</Badge>}
          </Link>
          <DesktopNav items={items} badges={badges} inverted={admin} />
          <div className="ml-auto flex items-center gap-3">
            <NotificationBell inverted={admin} />
            <UserMenu inverted={admin} />
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="container flex flex-1 flex-col gap-8 py-8 focus:outline-none sm:py-10">
        <Outlet />
      </main>
      <DemoFooter />
    </div>
  );
}
