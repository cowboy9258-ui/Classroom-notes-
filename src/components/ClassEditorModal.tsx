import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ClassItem } from '../types';

interface ClassEditorModalProps {
  open: boolean;
  editingClass: ClassItem | null;
  onClose: () => void;
  onSave: (name: string) => void;
}

export const ClassEditorModal: React.FC<ClassEditorModalProps> = ({
  open,
  editingClass,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setName(editingClass ? editingClass.name : '');
      setError('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open, editingClass]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a class name.');
      inputRef.current?.focus();
      return;
    }
    onSave(trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="class-editor-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-[#383b46] bg-[#1b1d24] p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4">
          <h2 id="class-editor-heading" className="text-xl font-semibold text-[#e9eaf0]">
            {editingClass ? 'Rename class' : 'Add class'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#383b46] bg-[#202229] text-[#a1a5b6] transition-colors hover:bg-[#30333e] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label
          htmlFor="class-name-input"
          className="mt-4 block text-sm font-medium text-[#c5c9d6]"
        >
          Class name
        </label>
        <input
          ref={inputRef}
          id="class-name-input"
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError('');
          }}
          placeholder="e.g. Algebra"
          maxLength={100}
          autoComplete="off"
          className="mt-2 w-full rounded-lg border border-[#383b46] bg-[#202229] px-3.5 py-2.5 text-sm text-[#e9eaf0] placeholder:text-[#787d8f] focus:border-[#6857dc] focus:outline-none focus:ring-2 focus:ring-[#6857dc]/40"
        />
        {error && <p className="mt-2 text-xs text-[#ff8595]">{error}</p>}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap shrink-0 rounded-lg border border-[#383b46] bg-[#202229] px-4 py-2 text-sm font-medium text-[#e9eaf0] transition-colors hover:bg-[#30333e]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="whitespace-nowrap shrink-0 rounded-lg border border-[#7868eb] bg-[#6857dc] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#5847cc]"
          >
            Save class
          </button>
        </div>
      </form>
    </div>
  );
};
