import type {
  AccountStatus,
  Availability,
  MentorshipStatus,
  ReportStatus,
  RequestStatus,
  SessionStatus,
  VerificationStatus,
} from '@/types';
import { Badge } from '@/components/ui/badge';
import {
  ACCOUNT_STATUS,
  AVAILABILITY,
  MENTORSHIP_STATUS,
  REPORT_STATUS,
  REQUEST_STATUS,
  SESSION_STATUS,
  VERIFICATION_STATUS,
} from '@/constants/labels';
import { TONE, type Tone } from '@/constants/tone';
import { cn } from '@/utils/cn';

export type StatusProps =
  | { kind: 'request'; status: RequestStatus }
  | { kind: 'mentorship'; status: MentorshipStatus }
  | { kind: 'session'; status: SessionStatus }
  | { kind: 'verification'; status: VerificationStatus }
  | { kind: 'account'; status: AccountStatus }
  | { kind: 'report'; status: ReportStatus }
  | { kind: 'availability'; status: Availability };

function display(props: StatusProps) {
  switch (props.kind) {
    case 'request':
      return REQUEST_STATUS[props.status];
    case 'mentorship':
      return MENTORSHIP_STATUS[props.status];
    case 'session':
      return SESSION_STATUS[props.status];
    case 'verification':
      return VERIFICATION_STATUS[props.status];
    case 'account':
      return ACCOUNT_STATUS[props.status];
    case 'report':
      return REPORT_STATUS[props.status];
    case 'availability':
      return AVAILABILITY[props.status];
  }
}

/** The colour-key tone for a status, for card edges and markers that sit beside the badge. */
export function statusTone(props: StatusProps): Tone {
  return display(props).tone;
}

/** A dot in the tone's colour, for legends and compact lists. */
export function ToneDot({ tone, className }: { tone: Tone; className?: string }) {
  return <span aria-hidden="true" className={cn('inline-block size-2 shrink-0 rounded-full', TONE[tone].dot, className)} />;
}

/** One badge for every status in PRODUCT.md §3, so colours stay consistent. */
export function StatusBadge(props: StatusProps & { label?: string; tone?: Tone; className?: string }) {
  const { label, tone } = display(props);
  const shown = props.tone ?? tone;
  return (
    <Badge variant={shown} className={props.className}>
      <ToneDot tone={shown} className="size-1.5" />
      {props.label ?? label}
    </Badge>
  );
}
