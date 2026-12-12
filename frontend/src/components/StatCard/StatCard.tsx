import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { TONE, toneEdge, type Tone } from '@/constants/tone';
import { cn } from '@/utils/cn';

interface StatCardProps {
  label: string;
  value: ReactNode;
  suffix?: ReactNode;
  icon?: LucideIcon;
  footer?: ReactNode;
  /** Colours the edge and icon by the colour key. Leave unset when the number carries no judgement. */
  tone?: Tone;
  /** Says in words what the tone means ("On track"), so the colour is never the only signal. */
  toneLabel?: string;
  className?: string;
}

export function StatCard({ label, value, suffix, icon: Icon, footer, tone, toneLabel, className }: StatCardProps) {
  return (
    <Card className={cn('flex flex-col gap-1.5 px-6 py-5', tone && toneEdge(tone), className)}>
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        {Icon &&
          (tone ? (
            <span className={cn('flex size-7 items-center justify-center rounded-full bg-background shadow-neu-xs', TONE[tone].text)}>
              <Icon className="size-3.5" aria-hidden="true" />
            </span>
          ) : (
            <Icon className="size-4" aria-hidden="true" />
          ))}
        {label}
        {tone && toneLabel && <span className={cn('ml-auto text-xs font-semibold', TONE[tone].text)}>{toneLabel}</span>}
      </span>
      <span className="text-[30px] font-bold leading-tight">
        {value}
        {suffix && <span className="ml-1.5 text-base font-medium text-muted-foreground">{suffix}</span>}
      </span>
      {footer}
    </Card>
  );
}
