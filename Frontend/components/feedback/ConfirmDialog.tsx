import { useUiStore } from '../../store/useUiStore';
import { Button } from '../ui/Button';

export function ConfirmDialog() {
  const { confirmDialog, closeConfirmDialog } = useUiStore();

  if (!confirmDialog.isOpen) return null;

  const handleConfirm = () => {
    confirmDialog.onConfirm?.();
    closeConfirmDialog();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="bg-white border border-[#E2E8F0] rounded-lg max-w-md w-full p-6 shadow-lg">
        <h2 id="confirm-dialog-title" className="text-base font-semibold text-[#0B2545]">
          {confirmDialog.title}
        </h2>
        <p className="text-sm text-[#64748B] mt-2 leading-relaxed">
          {confirmDialog.description}
        </p>
        <div className="flex items-center justify-end gap-3 mt-6">
          <Button type="button" variant="outline" onClick={closeConfirmDialog}>
            {confirmDialog.cancelLabel}
          </Button>
          <Button
            type="button"
            variant={confirmDialog.destructive ? 'danger' : 'primary'}
            onClick={handleConfirm}
          >
            {confirmDialog.confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export interface ConfirmationDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}

export function ConfirmationDialog({
  isOpen,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
  children,
}: ConfirmationDialogProps) {
  if (!isOpen) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="controlled-confirm-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="bg-white border border-[#E2E8F0] rounded-lg max-w-lg w-full p-6 shadow-lg">
        <h2 id="controlled-confirm-title" className="text-base font-semibold text-[#0B2545]">
          {title}
        </h2>
        <p className="text-sm text-[#64748B] mt-2 leading-relaxed">{description}</p>
        {children && <div className="mt-4">{children}</div>}
        <div className="flex items-center justify-end gap-3 mt-6">
          <Button type="button" variant="outline" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={destructive ? 'danger' : 'primary'}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
