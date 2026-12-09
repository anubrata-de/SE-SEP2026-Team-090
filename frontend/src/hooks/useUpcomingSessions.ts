import { useQueries } from '@tanstack/react-query';
import { api } from '@/api';
import type { Mentorship, Session } from '@/types';

export interface UpcomingSession {
  session: Session;
  mentorship: Mentorship;
}

/**
 * Every session across the given mentorships, oldest first. Shares the
 * ['sessions', id] cache with the mentorship page, so confirming there updates the calendar.
 */
export function useMentorshipSessions(mentorships: Mentorship[] | undefined): { items: UpcomingSession[]; isPending: boolean } {
  const list = mentorships ?? [];
  const results = useQueries({
    queries: list.map((m) => ({ queryKey: ['sessions', m.id], queryFn: () => api.listSessions(m.id) })),
  });
  const items = results
    .flatMap((r, i) => (r.data ?? []).map((session) => ({ session, mentorship: list[i] as Mentorship })))
    .sort((a, b) => a.session.scheduled_at.localeCompare(b.session.scheduled_at));
  return { items, isPending: mentorships === undefined || results.some((r) => r.isPending) };
}

/** Scheduled sessions still ahead and proposals awaiting a reply, across open mentorships. */
export function useUpcomingSessions(mentorships: Mentorship[] | undefined): { items: UpcomingSession[]; isPending: boolean } {
  const open = (mentorships ?? []).filter((m) => m.status === 'ACTIVE' || m.status === 'PAUSED' || m.status === 'SUSPENDED');
  const results = useQueries({
    queries: open.map((m) => ({ queryKey: ['sessions', m.id], queryFn: () => api.listSessions(m.id) })),
  });
  const now = Date.now();
  const items = results
    .flatMap((r, i) => (r.data ?? []).map((session) => ({ session, mentorship: open[i] as Mentorship })))
    .filter(({ session }) =>
      session.status === 'PROPOSED' || (session.status === 'SCHEDULED' && new Date(session.scheduled_at).getTime() > now),
    )
    .sort((a, b) => a.session.scheduled_at.localeCompare(b.session.scheduled_at));
  // Still loading while the mentorships themselves are: an empty list then would read as "0 sessions".
  return { items, isPending: mentorships === undefined || results.some((r) => r.isPending) };
}
