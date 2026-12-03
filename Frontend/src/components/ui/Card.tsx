import React from 'react';

export interface PanelProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  noPadding?: boolean;
}

export function Panel({
  title,
  subtitle,
  actions,
  noPadding = false,
  className = '',
  children,
  ...props
}: PanelProps) {
  return (
    <section
      className={`bg-white border border-[#E2E8F0] rounded-lg ${className}`}
      {...props}
    >
      {(title || subtitle || actions) && (
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[#E2E8F0]">
          <div className="min-w-0 flex-1">
            {title && (
              <h2 className="text-base font-semibold text-[#0B2545] leading-snug">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-xs text-[#64748B] mt-0.5">{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={noPadding ? '' : 'p-5'}>{children}</div>
    </section>
  );
}
