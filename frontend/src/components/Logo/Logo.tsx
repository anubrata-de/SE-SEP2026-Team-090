import { cn } from '@/utils/cn';

/** Two overlapping rings: a mentor and a student. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={cn('size-7 shrink-0', className)}>
      <circle cx="12" cy="16" r="8" strokeWidth="2.5" className="stroke-primary" />
      <circle cx="20" cy="16" r="8" strokeWidth="2.5" className="stroke-foreground" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5 text-lg font-bold', className)}>
      <LogoMark />
      <span>Mentor Connect</span>
    </span>
  );
}
