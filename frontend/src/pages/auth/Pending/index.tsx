import { Link, Navigate, useNavigate } from 'react-router';
import { CircleX, Clock, Pencil, RotateCcw } from 'lucide-react';
import { api } from '@/api';
import { useMe } from '@/context/AuthProvider';
import { homePath, needsProfile, profilePath } from '@/routes/guards';
import { Spinner } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDate } from '@/utils/format';
import { ROLE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import { cn } from '@/utils/cn';

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 text-base leading-relaxed">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-background text-sm font-bold text-primary shadow-neu-xs">
        {n}
      </span>
      <span>{children}</span>
    </li>
  );
}

/** D-11: waiting for admin verification, or rejected with a reason and a way to resubmit. */
export function PendingPage() {
  useTitle('Verification');
  const user = useMe();
  const navigate = useNavigate();
  const resubmit = useAction(() => api.resubmitVerification(), {
    success: 'Resubmitted for verification',
    onSuccess: () => navigate('/pending'),
  });

  if (user.role === 'ADMIN' || user.verification_status === 'VERIFIED' || needsProfile(user)) {
    return <Navigate to={homePath(user)} replace />;
  }
  const rejected = user.verification_status === 'REJECTED';
  const isStudent = user.role === 'STUDENT';

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
      <Card className="flex flex-col gap-5 rounded-[32px] shadow-neu-xl p-6 sm:p-10">
        <span
          className={cn(
            'flex size-14 items-center justify-center rounded-2xl',
            rejected ? 'bg-destructive-soft text-destructive-text' : 'bg-warning-soft text-warning',
          )}
        >
          {rejected ? <CircleX className="size-7" aria-hidden="true" /> : <Clock className="size-7" aria-hidden="true" />}
        </span>
        <div className="flex flex-col gap-2.5">
          <StatusBadge kind="verification" status={user.verification_status} className="w-fit" />
          <h1 className="text-[28px] font-bold leading-tight sm:text-[32px]">
            {rejected ? "Your account wasn't verified" : 'Your account is waiting for an admin'}
          </h1>
          <p className="text-[17px] leading-relaxed text-subtle">
            {rejected
              ? 'An admin checked your details and could not verify them. Fix the problem below, then resubmit.'
              : `An admin checks every new student and mentor account before it can ${isStudent ? 'send' : 'receive'} mentoring requests. You'll get a notification as soon as yours is verified.`}
          </p>
        </div>
        {rejected && user.rejection_reason && (
          <Alert variant="destructive">
            <CircleX aria-hidden="true" />
            <div>
              <p className="font-semibold">Reason given</p>
              <p>{user.rejection_reason}</p>
            </div>
          </Alert>
        )}
        <dl className="grid grid-cols-2 gap-4 rounded-2xl p-5 shadow-neu-inset-sm">
          <div className="flex flex-col gap-1">
            <dt className="text-sm text-muted-foreground">Account type</dt>
            <dd className="font-semibold">{ROLE_LABEL[user.role]}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-sm text-muted-foreground">Signed up</dt>
            <dd className="font-semibold">{formatDate(user.created_at)}</dd>
          </div>
        </dl>
        {rejected && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="outline">
                <Link to={profilePath(user)}>
                  <Pencil /> Edit profile
                </Link>
              </Button>
              <Button onClick={() => resubmit.mutate()} disabled={!user.can_resubmit || resubmit.isPending}>
                {resubmit.isPending ? <Spinner /> : <RotateCcw />}
                Resubmit for verification
              </Button>
            </div>
            {!user.can_resubmit && (
              <p className="text-sm text-muted-foreground">Save a change to your profile first. Resubmitting unchanged details isn't allowed.</p>
            )}
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-4 rounded-[32px] shadow-neu-xl p-6 sm:px-10 sm:py-8">
        <h2 className="text-xl font-bold">{rejected ? 'How to fix it' : 'While you wait'}</h2>
        <ol className="flex flex-col gap-3.5">
          {rejected ? (
            <>
              <Step n={1}>
                Open your{' '}
                <Link to={profilePath(user)} className="font-semibold text-primary hover:text-primary-hover">
                  profile
                </Link>{' '}
                and correct the details mentioned in the reason.
              </Step>
              <Step n={2}>Save the profile. The Resubmit button turns on once you've saved a change.</Step>
              <Step n={3}>Resubmit. Your account goes back into the admin queue, and the reason is cleared.</Step>
            </>
          ) : isStudent ? (
            <>
              <Step n={1}>
                Add skills and your experience so suggestions are sharper.{' '}
                <Link to="/student/profile" className="font-semibold text-primary hover:text-primary-hover">
                  Edit your profile
                </Link>
              </Step>
              <Step n={2}>
                Think about the decision you're facing, for example a job offer against higher studies. Mentors answer specific
                questions best.
              </Step>
              <Step n={3}>If your account isn't approved, you'll see the reason here, and you can edit your details and apply again.</Step>
            </>
          ) : (
            <>
              <Step n={1}>
                Add skills and your career path so the right students find you.{' '}
                <Link to="/mentor/profile" className="font-semibold text-primary hover:text-primary-hover">
                  Edit your profile
                </Link>
              </Step>
              <Step n={2}>Set your capacity. Most mentors keep the default of 2 mentees at a time.</Step>
              <Step n={3}>If your application isn't approved, you'll see the reason here and can apply again.</Step>
            </>
          )}
        </ol>
      </Card>
    </div>
  );
}
