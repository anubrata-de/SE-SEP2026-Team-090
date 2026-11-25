import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import type { Me } from '@/types';
import type { NavItem } from '@/components/layout/nav';

/** Counts shown next to nav items: pending requests for mentors, queues for admins. */
export function useNavBadges(user: Me): Partial<Record<NonNullable<NavItem['badgeKey']>, number>> {
  const isMentor = user.role === 'MENTOR' && user.verification_status === 'VERIFIED';
  const isAdmin = user.role === 'ADMIN';
  const inbox = useQuery({
    queryKey: ['requests', { status: 'PENDING' }],
    queryFn: () => api.listRequests({ status: 'PENDING' }),
    enabled: isMentor,
  });
  const queue = useQuery({ queryKey: ['verification-queue', {}], queryFn: () => api.getVerificationQueue(), enabled: isAdmin });
  const reports = useQuery({
    queryKey: ['reports', { status: 'OPEN' }],
    queryFn: () => api.listReports({ status: 'OPEN' }),
    enabled: isAdmin,
  });
  return {
    mentorInbox: inbox.data?.length,
    verification: queue.data?.length,
    openReports: reports.data?.length,
  };
}
