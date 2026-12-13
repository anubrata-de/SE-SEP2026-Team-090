import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthProvider';
import { homePath } from '@/routes/guards';

/**
 * Another tab signed in as someone else, so this tab now acts for them: open their home page rather than
 * leave the previous person's page on screen. A tab can only change user this way; in the tab itself, a
 * sign-in always follows a sign-out.
 */
export function useAccountSwitch(): void {
  const { user } = useAuth();
  const navigate = useNavigate();
  const shownId = useRef(user?.id);
  useEffect(() => {
    const before = shownId.current;
    shownId.current = user?.id;
    if (user && before !== undefined && before !== user.id) {
      toast(`You signed in as ${user.name} in another tab`);
      navigate(homePath(user), { replace: true });
    }
  }, [user, navigate]);
}
