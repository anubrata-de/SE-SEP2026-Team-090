import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { watchNotifications } from '@/api';

/**
 * Refreshes the notifications, and any open message thread, when the server says there's something new.
 * Every new message sends its reader a notification, so one signal covers both.
 */
export function useLiveNotifications(userId: number): void {
  const client = useQueryClient();
  useEffect(
    () =>
      watchNotifications(() => {
        void client.invalidateQueries({ queryKey: ['notifications'] });
        void client.invalidateQueries({ queryKey: ['messages'] });
      }),
    // The stream belongs to whoever was signed in when it opened: open a new one for a new user.
    [client, userId],
  );
}
