import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { initials } from '@/utils/format';
import { cn } from '@/utils/cn';

const SIZES = {
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-11 text-[15px]',
  xl: 'size-16 text-xl',
} as const;

export function PersonAvatar({
  name,
  src,
  size = 'md',
  tone = 'muted',
  className,
}: {
  name: string;
  /** A Google profile photo. Falls back to initials while it loads or if it fails. */
  src?: string | null;
  size?: keyof typeof SIZES;
  tone?: 'muted' | 'ink';
  className?: string;
}) {
  return (
    <Avatar className={cn(SIZES[size], className)}>
      {/* Google photo URLs can refuse requests that send a referrer. */}
      {src && <AvatarImage src={src} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback className={cn(SIZES[size], tone === 'ink' && 'bg-ink text-primary-foreground')} aria-hidden="true">
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}
