import { Navigate, Outlet, useLocation } from 'react-router';
import type { Me, Role } from '@/types';
import { FullPageSpinner } from '@/components/QueryState';
import { useAuth } from '@/context/AuthProvider';

/**
 * A new student or mentor fills in their profile first: the account joins the admin's verification queue
 * once the profile has at least one pathway and one domain (D-11).
 */
export function needsProfile(user: Me): boolean {
  return user.role !== 'ADMIN' && user.verification_status === 'PENDING' && !user.profile_complete;
}

/** Where each user lands after logging in. */
export function homePath(user: Me): string {
  if (user.role === 'ADMIN') return '/admin';
  if (needsProfile(user)) return profilePath(user);
  if (user.verification_status !== 'VERIFIED') return '/pending';
  return user.role === 'STUDENT' ? '/student' : '/mentor';
}

export function profilePath(user: Me): string {
  if (user.role === 'STUDENT') return '/student/profile';
  if (user.role === 'MENTOR') return '/mentor/profile';
  return '/admin';
}

interface RequireAuthProps {
  roles?: Role[];
  /**
   * Students and mentors must be VERIFIED (D-11); others go to their profile until it's filled in, then to
   * /pending. Profile and status pages opt out.
   */
  verified?: boolean;
}

export function RequireAuth({ roles, verified = true }: RequireAuthProps) {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return <FullPageSpinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homePath(user)} replace />;
  if (verified && user.role !== 'ADMIN' && user.verification_status !== 'VERIFIED') {
    return <Navigate to={homePath(user)} replace />;
  }
  return <Outlet />;
}

export function GuestOnly() {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return <FullPageSpinner />;
  if (user) {
    // Back to the page RequireAuth sent them from, or home. This redirect is what moves a user on
    // after signing in: navigating any earlier would reach RequireAuth before the user is in context.
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from ?? homePath(user)} replace />;
  }
  return <Outlet />;
}
