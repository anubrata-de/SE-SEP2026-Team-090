import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-semibold leading-none [&_svg]:size-3.5',
  {
    variants: {
      variant: {
        default: 'bg-primary-soft text-primary-hover',
        success: 'bg-success-soft text-success',
        warning: 'bg-warning-soft text-warning',
        destructive: 'bg-destructive-soft text-destructive-text',
        neutral: 'bg-muted text-subtle',
        solid: 'bg-primary text-primary-foreground',
        outline: 'border border-input bg-card text-subtle',
        dashed: 'rounded-md border border-dashed border-muted-foreground text-subtle',
        tag: 'rounded-md bg-muted font-medium text-subtle',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
