import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { CircleAlert, Compass } from 'lucide-react';
import { useAuth } from '@/context/AuthProvider';
import { homePath } from '@/routes/guards';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { useTitle } from '@/hooks/useTitle';

function Frame({ icon: Icon, title, body }: { icon: typeof Compass; title: string; body: string }) {
  const { user } = useAuth();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background px-4 text-center">
      <Logo />
      <span className="flex size-14 items-center justify-center rounded-2xl bg-background text-primary shadow-neu">
        <Icon className="size-7" aria-hidden="true" />
      </span>
      <div className="flex max-w-md flex-col gap-2">
        <h1 className="text-[28px] font-bold">{title}</h1>
        <p className="text-muted-foreground">{body}</p>
      </div>
      <Button asChild>
        <Link to={user ? homePath(user) : '/'}>{user ? 'Back to your dashboard' : 'Back to the home page'}</Link>
      </Button>
    </div>
  );
}

export function NotFoundPage() {
  useTitle('Page not found');
  return <Frame icon={Compass} title="Page not found" body="The link may be old, or the page may have moved." />;
}

export function RouteErrorPage() {
  const error = useRouteError();
  useTitle('Something went wrong');
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  return <Frame icon={CircleAlert} title="Something went wrong" body="An unexpected error stopped this page from loading. Try again in a moment." />;
}
