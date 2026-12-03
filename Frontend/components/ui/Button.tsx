import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#0B2545] text-white hover:bg-[#13315C] border border-[#0B2545] focus-visible:outline-[#0B2545]',
  secondary:
    'bg-[#F28C28] text-[#0B2545] font-semibold hover:bg-[#e07d1d] border border-[#F28C28] focus-visible:outline-[#F28C28]',
  outline:
    'bg-white text-[#0B2545] border border-[#E2E8F0] hover:bg-[#F4F6F9] hover:border-slate-300 focus-visible:outline-[#13315C]',
  ghost:
    'bg-transparent text-[#0B2545] border border-transparent hover:bg-slate-100 focus-visible:outline-[#13315C]',
  danger:
    'bg-[#C0392B] text-white border border-[#C0392B] hover:bg-[#a83024] focus-visible:outline-[#C0392B]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-xs min-h-[34px]',
  md: 'px-4 py-2 text-sm min-h-[40px]',
  lg: 'px-6 py-2.5 text-sm min-h-[44px]',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', loading = false, disabled, className = '', children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={`inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
        {...props}
      >
        {loading && (
          <span
            aria-hidden="true"
            className="inline-block w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin"
          />
        )}
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
