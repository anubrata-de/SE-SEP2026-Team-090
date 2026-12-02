import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center gap-3 rounded-3xl px-6 py-10 shadow-neu-inset-sm text-center', className)}>
      <span className="flex size-12 items-center justify-center rounded-2xl bg-background text-primary shadow-neu-sm">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <div className="flex max-w-md flex-col gap-1">
        <p className="font-semibold">{title}</p>
        {description && <div className="text-[15px] text-muted-foreground">{description}</div>}
      </div>
      {action}
    </div>
  );
}
