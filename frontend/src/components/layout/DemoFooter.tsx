import { useNavigate } from 'react-router';
import { Database, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { USE_MOCKS } from '@/api';
import { useAuth } from '@/context/AuthProvider';
import { resetDb } from '@/mocks';
import { ConfirmButton } from '@/components/ConfirmButton';
import { cn } from '@/utils/cn';

/**
 * Mock-mode notice with a reset, so testers can replay the demo from a clean seed.
 * `container` sets its width, so it lines up with the header or the page above it.
 */
export function DemoFooter({ className, container = 'container' }: { className?: string; container?: string }) {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  if (!USE_MOCKS) return null;
  return (
    <footer className={cn('bg-background', className)}>
      <div className={cn(container, 'flex flex-wrap items-center justify-between gap-3 py-4 text-sm text-muted-foreground')}>
        <p className="flex items-center gap-2">
          <Database className="size-4" aria-hidden="true" />
          Demo mode: generated people and mock data, stored only in this browser.
        </p>
        <ConfirmButton
          variant="ghost"
          size="sm"
          title="Reset the demo data?"
          description="Every change you made is replaced with the original sample data, and you'll be logged out."
          confirmLabel="Reset data"
          onConfirm={() => {
            resetDb();
            // Logs out the way AuthProvider does. client.clear() would also drop the 'me' query that
            // AuthProvider watches, leaving the old user on screen with every request failing.
            setUser(null);
            toast.success('Demo data reset');
            navigate('/login');
          }}
        >
          <RotateCcw /> Reset demo data
        </ConfirmButton>
      </div>
    </footer>
  );
}
