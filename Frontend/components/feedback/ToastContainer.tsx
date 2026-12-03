import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useUiStore } from '../../store/useUiStore';

export function ToastContainer() {
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
    >
      {toasts.map((t) => {
        const Icon =
          t.variant === 'success'
            ? CheckCircle2
            : t.variant === 'error'
              ? AlertCircle
              : t.variant === 'warning'
                ? AlertCircle
                : Info;
        const borderClass =
          t.variant === 'success'
            ? 'border-[#2E8B57]'
            : t.variant === 'error'
              ? 'border-[#C0392B]'
              : t.variant === 'warning'
                ? 'border-[#F28C28]'
                : 'border-[#13315C]';
        const iconColor =
          t.variant === 'success'
            ? 'text-[#2E8B57]'
            : t.variant === 'error'
              ? 'text-[#C0392B]'
              : t.variant === 'warning'
                ? 'text-[#F28C28]'
                : 'text-[#13315C]';

        return (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto bg-white border ${borderClass} rounded-lg p-3.5 shadow-sm flex items-start gap-3`}
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[#0B2545]">{t.title}</p>
              {t.description && (
                <p className="text-xs text-[#64748B] mt-0.5">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label={`Dismiss ${t.title}`}
              className="p-1 text-[#64748B] hover:text-[#0B2545] rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
