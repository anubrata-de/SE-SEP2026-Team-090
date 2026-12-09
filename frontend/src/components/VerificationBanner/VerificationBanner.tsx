import { useNavigate } from 'react-router';
import { CircleX, Clock, ListChecks, RotateCcw } from 'lucide-react';
import { api } from '@/api';
import { useMe } from '@/context/AuthProvider';
import { Spinner } from '@/components/QueryState';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useAction } from '@/cachingClient/query';
import { needsProfile } from '@/routes/guards';

/** On profile pages: why the account isn't verified yet, and the resubmit button once a change is saved. */
export function VerificationBanner() {
  const user = useMe();
  const navigate = useNavigate();
  const resubmit = useAction(() => api.resubmitVerification(), {
    success: 'Resubmitted for verification',
    onSuccess: () => navigate('/pending'),
  });
  if (user.verification_status === 'VERIFIED') return null;
  if (needsProfile(user)) {
    return (
      <Alert>
        <ListChecks aria-hidden="true" />
        <div className="flex flex-col gap-0.5">
          <span className="font-semibold">Finish your profile to send it for verification</span>
          <span>
            {user.role === 'STUDENT'
              ? "Choose at least one decision you're facing and one interest, then save. An admin checks every new account before it can send requests."
              : 'Choose at least one pathway and one domain you can speak to, then save. An admin checks every mentor before students can find them.'}
          </span>
        </div>
      </Alert>
    );
  }
  if (user.verification_status === 'PENDING') {
    return (
      <Alert variant="warning">
        <Clock aria-hidden="true" />
        <span>Your account is waiting for admin verification. You can complete your profile in the meantime.</span>
      </Alert>
    );
  }
  return (
    <Alert variant="destructive" className="flex-wrap items-center">
      <CircleX aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-semibold">Your account wasn't verified</span>
        <span>Reason: {user.rejection_reason}</span>
        <span className="text-sm">
          {user.can_resubmit ? 'You saved a change. Resubmit when you are ready.' : 'Fix the details below and save, then resubmit.'}
        </span>
      </div>
      <Button size="sm" onClick={() => resubmit.mutate()} disabled={!user.can_resubmit || resubmit.isPending}>
        {resubmit.isPending ? <Spinner /> : <RotateCcw />}
        Resubmit for verification
      </Button>
    </Alert>
  );
}
