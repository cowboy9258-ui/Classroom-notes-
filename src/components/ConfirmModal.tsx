import React, { useEffect } from 'react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  hideCancel?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  hideCancel = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-[#383b46] bg-[#1b1d24] p-6 shadow-2xl">
        <h2 id="confirm-modal-title" className="text-lg font-semibold text-[#e9eaf0]">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#a1a5b6]">{message}</p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          {!hideCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="whitespace-nowrap shrink-0 rounded-lg border border-[#383b46] bg-[#202229] px-4 py-2 text-sm font-medium text-[#e9eaf0] transition-colors hover:bg-[#30333e]"
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            className={`whitespace-nowrap shrink-0 rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors ${
              danger
                ? 'border border-[#e05265] bg-[#b32636] hover:bg-[#9b1f2e]'
                : 'border border-[#7868eb] bg-[#6857dc] hover:bg-[#5847cc]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
