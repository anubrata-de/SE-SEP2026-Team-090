import { useNavigate } from 'react-router';
import type { SignupRequired } from '@/api';
import { PersonAvatar } from '@/components/PersonAvatar';
import { Button } from '@/components/ui/button';

/** Who the first-time profile is for: the name and email from their Google account. */
export function SignupIdentity({ signup }: { signup: SignupRequired }) {
  const navigate = useNavigate();
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-muted px-3 py-2.5">
      <PersonAvatar name={signup.name} src={signup.avatar_url} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{signup.name}</p>
        <p className="truncate text-sm text-muted-foreground">{signup.email}</p>
      </div>
      <Button type="button" variant="link" size="sm" onClick={() => navigate('/login', { replace: true })}>
        Not you?
      </Button>
    </div>
  );
}
