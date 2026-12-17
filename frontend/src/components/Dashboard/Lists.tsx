import {
  Bell,
  CalendarCheck,
  CalendarX,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock,
  HeartHandshake,
  Inbox,
  MessageSquare,
  Star,
  type LucideIcon,
} from 'lucide-react';
import type { UpcomingSession } from '@/hooks/useUpcomingSessions';
import { PersonAvatar } from '@/components/PersonAvatar';
import { StatusBadge, statusTone } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { MODE_SHORT, SUGGESTION_TIER } from '@/constants/labels';
import { TONE, type Tone } from '@/constants/tone';
import { daysUntil, formatDay, timeAgo } from '@/utils/format';
import { cn } from '@/utils/cn';
import type { MentorSuggestion, Mentorship, Notification, NotificationType } from '@/types';
import { Row, RowList } from './Dashboard';

/** Open mentorships as compact rows. Quiet ones (no activity for a while) are tinted amber. */
export function MentorshipList({ mentorships, viewerId }: { mentorships: Mentorship[]; viewerId: number }) {
  return (
    <RowList>
      {mentorships.map((m) => {
        const other = m.student.id === viewerId ? m.mentor : m.student;
        const tone: Tone = m.is_stale ? 'warning' : statusTone({ kind: 'mentorship', status: m.status });
        return (
          <Row key={m.id} tone={tone} highlight={m.is_stale} to={`/mentorships/${m.id}`} label={`Mentorship with ${other.name}`}>
            <PersonAvatar name={other.name} size="sm" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{other.name}</span>
                <StatusBadge kind="mentorship" status={m.status} className="px-2 py-1 text-xs" />
                {m.is_stale && <span className={cn('text-xs font-semibold', TONE.warning.text)}>Quiet, send a message</span>}
              </span>
              <span className="truncate text-sm text-muted-foreground">
                {m.decision.name} · {MODE_SHORT[m.mode]} · last activity {timeAgo(m.last_activity_at)}
              </span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Row>
        );
      })}
    </RowList>
  );
}

/** Held sessions whose feedback window is still open and that the viewer hasn't rated. */
export function feedbackDue(items: UpcomingSession[]): UpcomingSession[] {
  return items.filter(({ session }) => session.status === 'COMPLETED' && session.feedback.open && !session.feedback.mine);
}

export function FeedbackList({ items, viewerId }: { items: UpcomingSession[]; viewerId: number }) {
  return (
    <RowList>
      {items.map(({ session, mentorship }) => {
        const other = mentorship.student.id === viewerId ? mentorship.mentor : mentorship.student;
        const closes = session.feedback.closes_at ? Math.max(1, daysUntil(session.feedback.closes_at)) : null;
        return (
          <Row key={session.id} tone="warning" highlight to={`/mentorships/${mentorship.id}`} label={`Give feedback on your session with ${other.name}`}>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-semibold">Session with {other.name}</span>
              <span className="text-sm text-muted-foreground">
                Held {formatDay(session.scheduled_at)}
                {closes !== null && (
                  <span className={cn('font-semibold', TONE[closes <= 1 ? 'destructive' : 'warning'].text)}> · closes in {closes} day{closes === 1 ? '' : 's'}</span>
                )}
              </span>
            </span>
            <span className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0')} aria-hidden="true">
              <Star /> Rate it
            </span>
          </Row>
        );
      })}
    </RowList>
  );
}

/** Suggested mentors with the first reason we suggested them. */
export function SuggestionList({ mentors }: { mentors: MentorSuggestion[] }) {
  return (
    <RowList>
      {mentors.map((m) => {
        // Every suggested mentor is open, so the colour and badge show the tier instead.
        const tier = SUGGESTION_TIER[m.tier];
        return (
          <Row key={m.id} tone={tier.tone} to={`/mentors/${m.id}`} label={`${m.name}, ${m.current_role}, ${tier.label.toLowerCase()}`}>
            <PersonAvatar name={m.name} size="sm" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{m.name}</span>
                <Badge variant={tier.tone} className="px-2 py-1 text-xs" title={tier.hint}>
                  {tier.label}
                </Badge>
              </span>
              <span className="truncate text-sm text-muted-foreground">
                {m.reasons[0] && <span className={cn('font-semibold', TONE.default.text)}>{m.reasons[0]} · </span>}
                {m.current_role}, {m.organisation}
              </span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Row>
        );
      })}
    </RowList>
  );
}

const NOTE_ICON: Record<NotificationType, LucideIcon> = {
  REQUEST_RECEIVED: Inbox,
  REQUEST_ACCEPTED: CircleCheck,
  REQUEST_DECLINED: CircleX,
  REQUEST_EXPIRED: Clock,
  REQUEST_REMINDER: Clock,
  SESSION_PROPOSED: CalendarCheck,
  SESSION_CONFIRMED: CalendarCheck,
  SESSION_DECLINED: CalendarX,
  SESSION_CANCELLED: CalendarX,
  FEEDBACK_OPEN: Star,
  MENTORSHIP_CHANGED: HeartHandshake,
  NEW_MESSAGE: MessageSquare,
  ACCOUNT_VERIFIED: CircleCheck,
  ACCOUNT_REJECTED: CircleX,
  INACTIVITY_NUDGE: Bell,
};

/** The colour of a notification by what it is about, from the same colour key. */
const NOTE_TONE: Record<NotificationType, Tone> = {
  REQUEST_RECEIVED: 'warning',
  REQUEST_ACCEPTED: 'success',
  REQUEST_DECLINED: 'destructive',
  REQUEST_EXPIRED: 'neutral',
  REQUEST_REMINDER: 'warning',
  SESSION_PROPOSED: 'warning',
  SESSION_CONFIRMED: 'success',
  SESSION_DECLINED: 'destructive',
  SESSION_CANCELLED: 'neutral',
  FEEDBACK_OPEN: 'warning',
  MENTORSHIP_CHANGED: 'default',
  NEW_MESSAGE: 'default',
  ACCOUNT_VERIFIED: 'success',
  ACCOUNT_REJECTED: 'destructive',
  INACTIVITY_NUDGE: 'warning',
};

/** The latest notifications, unread ones tinted and marked. */
export function ActivityList({ notifications }: { notifications: Notification[] }) {
  return (
    <RowList>
      {notifications.map((n) => {
        const Icon = NOTE_ICON[n.type] ?? Bell;
        const tone = NOTE_TONE[n.type] ?? 'neutral';
        const unread = !n.read_at;
        return (
          <Row key={n.id} tone={tone} highlight={unread} highlightTone="default" to={n.link ?? '/notifications'} label={`${unread ? 'Unread: ' : ''}${n.title}`}>
            <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg bg-background', TONE[tone].text)}>
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-center gap-2">
                <span className={cn('truncate text-sm', unread ? 'font-bold' : 'font-semibold')}>{n.title}</span>
                {unread && <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {timeAgo(n.created_at)} · {n.body}
              </span>
            </span>
          </Row>
        );
      })}
    </RowList>
  );
}
