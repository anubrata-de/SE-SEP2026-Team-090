import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { initials } from '@/lib/format';
import { cn } from '@/lib/utils';

const SIZES = {
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-11 text-[15px]',
  xl: 'size-16 text-xl',
} as const;

export function PersonAvatar({
  name,
  size = 'md',
  tone = 'muted',
  className,
}: {
  name: string;
  size?: keyof typeof SIZES;
  tone?: 'muted' | 'ink';
  className?: string;
}) {
  return (
    <Avatar className={cn(SIZES[size], className)}>
      <AvatarFallback className={cn(SIZES[size], tone === 'ink' && 'bg-ink text-primary-foreground')} aria-hidden="true">
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}
