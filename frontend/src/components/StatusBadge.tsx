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
} from '@/lib/labels';

type Props =
  | { kind: 'request'; status: RequestStatus }
  | { kind: 'mentorship'; status: MentorshipStatus }
  | { kind: 'session'; status: SessionStatus }
  | { kind: 'verification'; status: VerificationStatus }
  | { kind: 'account'; status: AccountStatus }
  | { kind: 'report'; status: ReportStatus }
  | { kind: 'availability'; status: Availability };

/** One badge for every status in PRODUCT.md §3, so colours stay consistent. */
export function StatusBadge(props: Props & { label?: string; className?: string }) {
  const display = (() => {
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
  })();
  return (
    <Badge variant={display.tone} className={props.className}>
      {props.label ?? display.label}
    </Badge>
  );
}
