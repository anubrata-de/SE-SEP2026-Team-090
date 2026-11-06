import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface StatCardProps {
  label: string;
  value: ReactNode;
  suffix?: ReactNode;
  icon?: LucideIcon;
  footer?: ReactNode;
  className?: string;
}

export function StatCard({ label, value, suffix, icon: Icon, footer, className }: StatCardProps) {
  return (
    <Card className={cn('flex flex-col gap-1.5 px-6 py-5', className)}>
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        {Icon && <Icon className="size-4" aria-hidden="true" />}
        {label}
      </span>
      <span className="text-[30px] font-bold leading-tight">
        {value}
        {suffix && <span className="ml-1.5 text-base font-medium text-muted-foreground">{suffix}</span>}
      </span>
      {footer}
    </Card>
  );
}
