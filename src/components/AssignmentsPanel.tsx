import React, { useMemo, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import type { ClassItem, NoteItem } from '../types';
import { CLASS_ACCENTS } from '../utils/storage';

interface AssignmentsPanelProps {
  mode: 'single-class' | 'all-classes';
  classes: ClassItem[];
  activeClassId: string;
  onCreateAssignment: (classId: string, title: string, due: string) => void;
  onToggleDone: (noteId: string, done: boolean) => void;
  onChangeDue: (noteId: string, due: string) => void;
  onDeleteAssignment: (noteId: string) => void;
  onOpenAssignmentNote: (classId: string, noteId: string) => void;
}

type AssignmentFilter = 'all' | 'open' | 'completed';

export const AssignmentsPanel: React.FC<AssignmentsPanelProps> = ({
  mode,
  classes,
  activeClassId,
  onCreateAssignment,
  onToggleDone,
  onChangeDue,
  onDeleteAssignment,
  onOpenAssignmentNote,
}) => {
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [targetClassId, setTargetClassId] = useState(activeClassId);
  const [filter, setFilter] = useState<AssignmentFilter>('all');

  React.useEffect(() => {
    setTargetClassId(activeClassId);
  }, [activeClassId]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const rows = useMemo(() => {
    const list: Array<{ cls: ClassItem; note: NoteItem; accent: string }> = [];
    classes.forEach((cls, idx) => {
      if (mode === 'single-class' && cls.id !== activeClassId) return;
      const accent = CLASS_ACCENTS[idx % CLASS_ACCENTS.length];
      cls.notes.forEach((note) => {
        if (!note.assignment) return;
        if (filter === 'open' && note.done) return;
        if (filter === 'completed' && !note.done) return;
        list.push({ cls, note, accent });
      });
    });

    return list.sort((a, b) => {
      if (!!a.note.done !== !!b.note.done) return a.note.done ? 1 : -1;
      if (a.note.due && b.note.due) return a.note.due.localeCompare(b.note.due);
      if (a.note.due) return -1;
      if (b.note.due) return 1;
      return b.note.date.localeCompare(a.note.date);
    });
  }, [classes, mode, activeClassId, filter]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    onCreateAssignment(
      mode === 'all-classes' ? targetClassId : activeClassId,
      trimmed,
      due
    );
    setTitle('');
    setDue('');
  };

  return (
    <section className="rounded-xl border border-[#282c38] bg-[#191c24] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">
            {mode === 'all-classes' ? 'All assignments' : 'Class assignments'}
          </h2>
          <p className="mt-0.5 text-xs text-[#8f96ab]">
            Track deadlines, mark tasks complete, or open any assignment to write notes.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[#282c38] bg-[#14161d] p-1">
          {(
            [
              ['all', 'All'],
              ['open', 'Open'],
              ['completed', 'Completed'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                filter === key
                  ? 'bg-[#2a2f3d] text-white'
                  : 'text-[#8f96ab] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className={`mt-5 grid grid-cols-1 gap-2.5 ${
          mode === 'all-classes'
            ? 'md:grid-cols-[2fr_1fr_1fr_auto]'
            : 'sm:grid-cols-[2fr_1fr_auto]'
        }`}
      >
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Assignment name"
          required
          className="min-w-0 rounded-lg border border-[#2c3140] bg-[#14161d] px-3.5 py-2 text-sm text-[#e9eaf0] placeholder:text-[#6f768a] focus:border-[#6c5ce7] focus:outline-none"
        />

        {mode === 'all-classes' && (
          <select
            value={targetClassId}
            onChange={(e) => setTargetClassId(e.target.value)}
            aria-label="Select class"
            className="min-w-0 rounded-lg border border-[#2c3140] bg-[#14161d] px-3 py-2 text-sm text-[#e9eaf0] focus:border-[#6c5ce7] focus:outline-none"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}

        <input
          type="date"
          value={due}
          onChange={(e) => setDue(e.target.value)}
          aria-label="Due date"
          className="min-w-0 rounded-lg border border-[#2c3140] bg-[#14161d] px-3 py-2 text-sm text-[#e9eaf0] tabular-nums focus:border-[#6c5ce7] focus:outline-none"
        />

        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#5b4bd4]"
        >
          <Plus className="h-4 w-4" />
          Add assignment
        </button>
      </form>

      <div className="mt-5 divide-y divide-[#252936]">
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#8f96ab]">
            {filter === 'all'
              ? 'No assignments yet. Add one above to get started.'
              : `No ${filter} assignments.`}
          </p>
        ) : (
          rows.map(({ cls, note, accent }) => {
            const isOverdue = !note.done && !!note.due && note.due < todayIso;
            const isDueToday = !note.done && !!note.due && note.due === todayIso;

            return (
              <div
                key={note.id}
                className="flex flex-wrap items-center gap-3 py-3 sm:flex-nowrap"
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={!!note.done}
                  aria-label={`Mark ${note.title} complete`}
                  onClick={() => onToggleDone(note.id, !note.done)}
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                    note.done
                      ? 'border-[#6c5ce7] bg-[#6c5ce7] text-white'
                      : 'border-[#3c4356] bg-[#14161d] text-transparent hover:border-[#6c5ce7]'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenAssignmentNote(cls.id, note.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div
                    className={`truncate text-sm font-medium transition-colors hover:text-[#b9aaff] ${
                      note.done ? 'text-[#7c8399] line-through' : 'text-[#e9eaf0]'
                    }`}
                  >
                    {note.title || 'Untitled assignment'}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#8f96ab]">
                    {mode === 'all-classes' && (
                      <>
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: accent }}
                          className="inline-block h-2 w-2 rounded-[2px]"
                        />
                        <span>{cls.name}</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span>Open notes</span>
                    {isOverdue && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#ff8595]">Overdue</span>
                      </>
                    )}
                    {isDueToday && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#f5b759]">Due today</span>
                      </>
                    )}
                  </div>
                </button>

                <input
                  type="date"
                  value={note.due || ''}
                  onChange={(e) => onChangeDue(note.id, e.target.value)}
                  aria-label="Assignment due date"
                  className="w-auto rounded-lg border border-[#2c3140] bg-[#14161d] px-2.5 py-1.5 text-xs text-[#d4d8e4] tabular-nums focus:border-[#6c5ce7] focus:outline-none"
                />

                <button
                  type="button"
                  onClick={() => onDeleteAssignment(note.id)}
                  title="Delete assignment"
                  aria-label={`Delete ${note.title}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#7c8399] transition-colors hover:bg-[#2b2229] hover:text-[#ff8595]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
