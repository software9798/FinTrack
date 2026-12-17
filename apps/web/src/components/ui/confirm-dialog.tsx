import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './dialog';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'destructive' | 'primary';
  loading?: boolean;
  onConfirm: () => void | boolean | Promise<void | boolean>;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  loading = false,
  onConfirm,
}: ConfirmDialogProps) {
  const [submitting, setSubmitting] = React.useState(false);
  const busy = loading || submitting;
  const isDanger = variant === 'danger' || variant === 'destructive';
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="mb-2 flex items-center gap-2.5">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                isDanger
                  ? 'bg-rose-500/15 text-rose-500'
                  : 'bg-violet-500/15 text-violet-500 dark:text-violet-300'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
            <DialogTitle>{title}</DialogTitle>
          </div>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (busy) return;
              setSubmitting(true);
              try {
                const result = await onConfirm();
                if (result !== false) {
                  onOpenChange(false);
                }
              } finally {
                setSubmitting(false);
              }
            }}
            className={
              isDanger
                ? 'bg-rose-600 text-white hover:bg-rose-500 border-transparent'
                : undefined
            }
          >
            {busy ? 'Processing...' : confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
