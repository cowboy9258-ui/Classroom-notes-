import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  FileImage,
  FileText,
  Plus,
  Search,
} from 'lucide-react';
import type { NoteItem } from '../types';

interface ClassNotesIndexProps {
  notes: NoteItem[];
  activeNoteId: string;
  onSelectNote: (noteId: string) => void;
  onCreateNote: () => void;
}

type FilterKind = 'all' | 'notes' | 'assignments';

export const ClassNotesIndex: React.FC<ClassNotesIndexProps> = ({
  notes,
  activeNoteId,
  onSelectNote,
  onCreateNote,
}) => {
  const [filter, setFilter] = useState<FilterKind>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((n) => {
      if (filter === 'notes' && n.assignment) return false;
      if (filter === 'assignments' && !n.assignment) return false;
      if (!q) return true;
      return `${n.title} ${n.source} ${n.transcript}`.toLowerCase().includes(q);
    });
  }, [notes, filter, query]);

  return (
    <div className="flex w-full shrink-0 flex-col rounded-xl border border-[#282c38] bg-[#14161d] p-3 lg:w-[244px]">
      <button
        type="button"
        onClick={onCreateNote}
        className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[#5b4bd4]"
      >
        <Plus className="h-3.5 w-3.5" />
        New note
      </button>

      <div className="relative mt-2.5">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#7c8399]" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter in class…"
          aria-label="Filter notes in class"
          className="w-full rounded-lg border border-[#282c38] bg-[#191c24] py-1.5 pr-2.5 pl-8 text-xs text-[#e9eaf0] placeholder:text-[#7c8399] focus:border-[#6c5ce7] focus:outline-none"
        />
      </div>

      <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg bg-[#191c24] p-1">
        {(
          [
            ['all', 'All'],
            ['notes', 'Notes'],
            ['assignments', 'Tasks'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              filter === key
                ? 'bg-[#2a2f3d] text-white'
                : 'text-[#8f96ab] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-3 max-h-[260px] space-y-1 overflow-y-auto pr-0.5 lg:max-h-[calc(100vh-280px)]">
        {filtered.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-[#7c8399]">
            No matching entries.
          </p>
        ) : (
          filtered.map((n) => {
            const isActive = n.id === activeNoteId;
            const dateLabel = new Date(n.date).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            });

            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectNote(n.id)}
                className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  isActive
                    ? 'bg-[#242836] text-white'
                    : 'text-[#c8cddb] hover:bg-[#1b1e28] hover:text-white'
                }`}
              >
                <span className="mt-0.5 shrink-0">
                  {n.assignment ? (
                    n.done ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#249d84]" />
                    ) : (
                      <ClipboardList className="h-3.5 w-3.5 text-[#9ca3b8]" />
                    )
                  ) : n.paperImages?.length ? (
                    <FileImage className="h-3.5 w-3.5 text-[#9ca3b8]" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 text-[#9ca3b8]" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div
                    className={`truncate text-xs font-medium ${
                      n.assignment && n.done ? 'line-through opacity-70' : ''
                    }`}
                  >
                    {n.title || 'Untitled lesson'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#7c8399] tabular-nums">
                    {n.assignment && n.due ? `Due ${n.due}` : dateLabel}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
