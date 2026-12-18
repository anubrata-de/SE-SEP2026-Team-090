import { BASE_URL } from '@/api/http';

const RETRY_MS = 30_000;

/**
 * Calls `onChange` when the signed-in user may have something new, from the backend's event stream
 * (GET /me/notifications/stream). Returns the function that stops watching.
 *
 * Only a visible page stays connected: browsers allow about six connections to one server, so a few
 * background tabs would otherwise block every other request. Coming back to a tab reconnects, and the
 * server starts every connection with a change, since something may have been missed in between.
 */
export function watchServer(onChange: () => void): () => void {
  let source: EventSource | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const close = () => {
    clearTimeout(retry);
    source?.close();
    source = undefined;
  };
  const connect = () => {
    close();
    if (document.hidden) return;
    const opened = new EventSource(`${BASE_URL}/me/notifications/stream`, { withCredentials: true });
    opened.addEventListener('change', onChange);
    opened.onerror = () => {
      // After a dropped connection the browser reconnects by itself. It gives up only when the server refuses.
      if (opened.readyState !== EventSource.CLOSED) return;
      onChange(); // If the session has ended, this request's 401 signs the page out.
      retry = setTimeout(connect, RETRY_MS);
    };
    source = opened;
  };

  connect();
  document.addEventListener('visibilitychange', connect);
  return () => {
    document.removeEventListener('visibilitychange', connect);
    close();
  };
}

/** Mock mode has no server to push: look again now and then. Nothing leaves the browser. */
export function watchMock(onChange: () => void): () => void {
  const timer = setInterval(onChange, RETRY_MS);
  return () => clearInterval(timer);
}
