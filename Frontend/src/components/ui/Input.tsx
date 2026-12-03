import React, { useId } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, helperText, id, className = '', ...props }, ref) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={inputId} className="text-xs font-semibold text-[#0B2545]">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error)}
          className={`w-full px-3 py-2 text-sm bg-white text-[#0B2545] border rounded-md transition-colors placeholder:text-[#64748B]/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13315C] ${
            error ? 'border-[#C0392B]' : 'border-[#E2E8F0] hover:border-slate-300'
          } ${className}`}
          {...props}
        />
        {error && (
          <span role="alert" className="text-xs text-[#C0392B]">
            {error}
          </span>
        )}
        {!error && helperText && (
          <span className="text-xs text-[#64748B]">{helperText}</span>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, id, className = '', children, ...props }, ref) => {
    const generatedId = useId();
    const selectId = id ?? generatedId;
    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={selectId} className="text-xs font-semibold text-[#0B2545]">
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          aria-invalid={Boolean(error)}
          className={`w-full px-3 py-2 text-sm bg-white text-[#0B2545] border rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13315C] ${
            error ? 'border-[#C0392B]' : 'border-[#E2E8F0] hover:border-slate-300'
          } ${className}`}
          {...props}
        >
          {children}
        </select>
        {error && (
          <span role="alert" className="text-xs text-[#C0392B]">
            {error}
          </span>
        )}
      </div>
    );
  }
);

Select.displayName = 'Select';
