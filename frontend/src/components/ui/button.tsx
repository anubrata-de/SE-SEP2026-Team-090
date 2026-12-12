import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/utils/cn';

const buttonVariants = cva(
  // Soft UI: pills raised off the page that press in while held.
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-[15px] font-semibold transition-[color,background-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-60 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        // Every button that shares the page colour also gets a visible border, so its edge
        // doesn't depend on the soft shadow alone (the shadow is hard to see on some screens).
        default: 'border border-primary-hover bg-primary text-primary-foreground shadow-neu hover:bg-primary-hover active:shadow-neu-inset-xs',
        destructive:
          'border border-destructive bg-destructive text-destructive-foreground shadow-neu hover:bg-destructive/90 active:shadow-neu-inset-xs',
        outline:
          'border border-button-edge bg-card text-foreground shadow-neu-xs hover:border-primary/50 hover:bg-primary-soft hover:text-primary active:shadow-neu-inset-xs',
        'outline-primary':
          'border border-primary/45 bg-card text-primary shadow-neu-xs hover:border-primary hover:bg-primary-soft hover:text-primary-hover active:shadow-neu-inset-xs',
        secondary:
          'border border-button-edge bg-secondary text-secondary-foreground shadow-neu-xs hover:border-primary/50 hover:text-primary active:shadow-neu-inset-xs',
        ghost: 'border border-transparent text-subtle hover:border-button-edge hover:bg-card hover:text-foreground',
        link: 'h-auto px-0 text-primary underline-offset-4 hover:text-primary-hover hover:underline',
      },
      size: {
        default: 'h-11 px-5',
        sm: 'h-9 px-3 text-sm',
        lg: 'h-12 px-6 text-base',
        icon: 'h-11 w-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        type={asChild ? undefined : (type ?? 'button')}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
