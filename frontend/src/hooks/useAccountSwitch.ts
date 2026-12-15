import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthProvider';
import { onSessionMessage } from '@/context/tabSync';
import { homePath } from '@/routes/guards';

/**
 * Another tab signed in as someone else, so this tab now acts for them: open their home page rather than
 * the previous person's page. Switching accounts usually logs out first, which sends this tab to the
 * sign-in page with the old page saved to return to, so the last person is remembered across a log-out.
 */
export function useAccountSwitch(): void {
  const { user } = useAuth();
  const navigate = useNavigate();
  const lastId = useRef(user?.id);
  /** The new person another tab signed in as, until this tab has loaded them. */
  const switchingTo = useRef<number>();

  useEffect(
    () =>
      onSessionMessage((message) => {
        const isSwitch = message.type === 'signed-in' && lastId.current !== undefined && message.userId !== lastId.current;
        switchingTo.current = isSwitch ? message.userId : undefined;
      }),
    [],
  );

  useEffect(() => {
    if (!user) return;
    lastId.current = user.id;
    if (switchingTo.current === user.id) {
      toast(`You signed in as ${user.name} in another tab`);
      // Runs after GuestOnly's own redirect to the saved page, so this one wins.
      navigate(homePath(user), { replace: true });
    }
    switchingTo.current = undefined;
  }, [user, navigate]);
}
