import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/utils/cn';

const badgeVariants = cva(
  // Soft UI: status pills sit raised with coloured text; tags and outlines are pressed in.
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-background px-3 py-1.5 text-[13px] font-semibold leading-none [&_svg]:size-3.5',
  {
    variants: {
      variant: {
        default: 'text-primary shadow-neu-xs',
        success: 'text-success shadow-neu-xs',
        warning: 'text-warning shadow-neu-xs',
        destructive: 'text-destructive-text shadow-neu-xs',
        neutral: 'text-subtle shadow-neu-xs',
        solid: 'bg-primary px-2 py-1 text-primary-foreground',
        outline: 'text-subtle shadow-neu-inset-xs',
        dashed: 'border border-dashed border-muted-foreground bg-transparent text-subtle',
        tag: 'font-medium text-foreground shadow-neu-inset-xs',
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
