/**
 * Tells this site's other open tabs when the user signs in or out, through a localStorage key: writing it
 * fires a `storage` event in every other tab of the same browser and site, never in the tab that wrote it.
 *
 * All tabs share one session cookie, so a sign-in or sign-out in one tab already applies to the others on
 * the server. Without this they'd show the old user until their next request.
 */

const KEY = 'mentor-connect.session';

export type SessionMessage = { type: 'signed-in'; userId: number } | { type: 'signed-out' };

export function announceSession(message: SessionMessage): void {
  try {
    // `at` makes each message new; removing the key straight away keeps nothing about the user in storage.
    localStorage.setItem(KEY, JSON.stringify({ ...message, at: Date.now() }));
    localStorage.removeItem(KEY);
  } catch {
    // No storage (privacy mode, quota): the other tabs catch up on their next request instead.
  }
}

/** Calls `handler` with each message another tab announces. Returns the function that stops listening. */
export function onSessionMessage(handler: (message: SessionMessage) => void): () => void {
  const listener = (event: StorageEvent) => {
    if (event.key !== KEY || !event.newValue) return; // the removal that follows each message
    let message: SessionMessage;
    try {
      message = JSON.parse(event.newValue) as SessionMessage;
    } catch {
      return;
    }
    if (message.type === 'signed-out' || (message.type === 'signed-in' && typeof message.userId === 'number')) {
      handler(message);
    }
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}
