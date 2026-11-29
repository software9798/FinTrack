import * as React from 'react';
import { cn } from '../../utils/cn';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type, ...props }, ref) => (
  <input
    type={type}
    className={cn(
      'flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/70 disabled:cursor-not-allowed disabled:opacity-50 dark:border-violet-400/25 dark:bg-[#0B0F26]/90 dark:text-slate-100 dark:placeholder:text-slate-400',
      className
    )}
    ref={ref}
    {...props}
  />
));
Input.displayName = 'Input';
