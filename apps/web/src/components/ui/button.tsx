import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../utils/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 shrink-0 cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-[0_6px_20px_rgba(124,58,237,0.35)] hover:from-violet-500 hover:to-purple-500 active:scale-[0.99]',
        secondary:
          'bg-slate-100 text-slate-900 hover:bg-slate-200 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/25 border border-slate-200 dark:border-violet-400/25',
        outline:
          'border border-slate-200 bg-white/80 text-slate-800 hover:bg-slate-100 dark:border-violet-400/25 dark:bg-white/[0.03] dark:text-slate-100 dark:hover:bg-violet-500/15',
        ghost:
          'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.06] dark:hover:text-white',
        destructive:
          'bg-rose-600 text-white hover:bg-rose-500 shadow-sm',
        positive:
          'bg-emerald-600 text-white hover:bg-emerald-500 shadow-sm',
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-8 rounded-lg px-3 text-xs',
        lg: 'h-11 rounded-xl px-6 text-sm',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
