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
        default: 'bg-primary text-primary-foreground shadow-neu hover:bg-primary-hover active:shadow-neu-inset-xs',
        destructive: 'bg-destructive text-destructive-foreground shadow-neu hover:bg-destructive/90 active:shadow-neu-inset-xs',
        outline: 'bg-background text-foreground shadow-neu-sm hover:text-primary active:shadow-neu-inset-xs',
        'outline-primary': 'bg-background text-primary shadow-neu-sm hover:text-primary-hover active:shadow-neu-inset-xs',
        secondary: 'bg-secondary text-secondary-foreground shadow-neu-sm hover:text-primary active:shadow-neu-inset-xs',
        ghost: 'text-subtle hover:text-foreground hover:shadow-neu-inset-xs',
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
