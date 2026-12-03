import React from 'react';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Card';

export interface EntityFormProps {
  title: string;
  subtitle?: string;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  submitLabel?: string;
  isSubmitting?: boolean;
  children: React.ReactNode;
}

export function EntityForm({
  title,
  subtitle,
  onSubmit,
  onCancel,
  submitLabel = 'Save Record',
  isSubmitting = false,
  children,
}: EntityFormProps) {
  return (
    <Panel title={title} subtitle={subtitle}>
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">{children}</div>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isSubmitting}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
