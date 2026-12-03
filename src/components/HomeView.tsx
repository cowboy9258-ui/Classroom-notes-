import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
  FileText,
  FolderUp,
  GripVertical,
  Pencil,
  Plus,
  ScanLine,
  Search,
} from 'lucide-react';
import type { ClassItem, NoteItem } from '../types';
import { CLASS_ACCENTS } from '../utils/storage';
import { noteHtmlToPlainText } from '../utils/richText';

interface HomeViewProps {
  classes: ClassItem[];
  googleConnected: boolean;
  onAddClass: () => void;
  onRenameClass: (cls: ClassItem) => void;
  onMoveClass: (id: string, targetIndex: number) => void;
  onOpenClassNotes: (cls: ClassItem) => void;
  onOpenClassAssignments: (cls: ClassItem) => void;
  onOpenSpecificNote: (classId: string, noteId: string) => void;
  onOpenQuickScan: () => void;
  onOpenDriveImport: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  classes,
  googleConnected,
  onAddClass,
  onRenameClass,
  onMoveClass,
  onOpenClassNotes,
  onOpenClassAssignments,
  onOpenSpecificNote,
  onOpenQuickScan,
  onOpenDriveImport,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const metrics = useMemo(() => {
    let totalNotes = 0;
    let openAssignments = 0;
    let completedAssignments = 0;

    for (const c of classes) {
      for (const n of c.notes) {
        if (n.assignment) {
          if (n.done) completedAssignments++;
          else openAssignments++;
        } else {
          totalNotes++;
        }
      }
    }

    return {
      classCount: classes.length,
      totalNotes,
      openAssignments,
      completedAssignments,
    };
  }, [classes]);

  const upcomingAssignments = useMemo(() => {
    const items: Array<{ cls: ClassItem; note: NoteItem; accent: string }> = [];
    classes.forEach((cls, idx) => {
      const accent = CLASS_ACCENTS[idx % CLASS_ACCENTS.length];
      cls.notes.forEach((note) => {
        if (note.assignment && !note.done) {
          items.push({ cls, note, accent });
        }
      });
    });

    return items.sort((a, b) => {
      if (a.note.due && b.note.due) return a.note.due.localeCompare(b.note.due);
      if (a.note.due) return -1;
      if (b.note.due) return 1;
      return b.note.date.localeCompare(a.note.date);
    });
  }, [classes]);

  const recentNotes = useMemo(() => {
    const items: Array<{ cls: ClassItem; note: NoteItem; accent: string }> = [];
    classes.forEach((cls, idx) => {
      const accent = CLASS_ACCENTS[idx % CLASS_ACCENTS.length];
      cls.notes.forEach((note) => {
        items.push({ cls, note, accent });
      });
    });

    return items
      .sort((a, b) => b.note.date.localeCompare(a.note.date))
      .slice(0, 5);
  }, [classes]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const hits: Array<{
      cls: ClassItem;
      note: NoteItem;
      accent: string;
      preview: string;
    }> = [];

    classes.forEach((cls, idx) => {
      const accent = CLASS_ACCENTS[idx % CLASS_ACCENTS.length];
      cls.notes.forEach((note) => {
        const plain = noteHtmlToPlainText(note.notes);
        const hay = `${cls.name} ${note.title} ${plain} ${note.source} ${note.transcript}`.toLowerCase();
        if (hay.includes(q)) {
          hits.push({
            cls,
            note,
            accent,
            preview: plain.slice(0, 110) || note.source.slice(0, 110) || 'Empty note',
          });
        }
      });
    });
    return hits.slice(0, 10);
  }, [classes, searchQuery]);

  return (
    <div className="mx-auto w-full max-w-[1260px] px-4 py-6 sm:px-8 lg:py-9">
      {/* Top Overview Header */}
      <div className="flex flex-col gap-4 border-b border-[#242834] pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Study Overview
          </h1>
          <p className="mt-1 text-sm text-[#8f96ab]">
            Open any class notebook, import from Google Drive, record lectures, or create Docs &amp; Slides study decks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-60 sm:flex-initial">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7c8399]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes & tasks…"
              aria-label="Search notes and assignments"
              className="w-full rounded-lg border border-[#2c3140] bg-[#161923] py-2 pr-3 pl-9 text-sm text-[#e9eaf0] placeholder:text-[#7c8399] focus:border-[#6c5ce7] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={onOpenDriveImport}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-[#161923] px-3.5 py-2 text-sm font-medium text-[#e9eaf0] transition-colors hover:bg-[#202433]"
          >
            <FolderUp className="h-4 w-4" />
            {googleConnected ? 'Import from Drive' : 'Import material'}
          </button>
          <button
            type="button"
            onClick={onOpenQuickScan}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-[#161923] px-3.5 py-2 text-sm font-medium text-[#e9eaf0] transition-colors hover:bg-[#202433]"
          >
            <ScanLine className="h-4 w-4" />
            Scan paper
          </button>
          <button
            type="button"
            onClick={onAddClass}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#5b4bd4]"
          >
            <Plus className="h-4 w-4" />
            Add class
          </button>
        </div>
      </div>

      {/* Live Search Results */}
      {searchQuery.trim() && (
        <section className="mt-6 rounded-xl border border-[#2c3140] bg-[#161923] p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Search results ({searchResults.length})
            </h2>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs text-[#8f96ab] hover:text-white"
            >
              Clear search
            </button>
          </div>
          {searchResults.length === 0 ? (
            <p className="mt-3 text-sm text-[#8f96ab]">
              No matching notes or assignments found for “{searchQuery.trim()}”.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[#252936]">
              {searchResults.map(({ cls, note, accent, preview }) => (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => onOpenSpecificNote(cls.id, note.id)}
                  className="flex w-full items-start justify-between gap-4 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-[#202430]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        style={{ backgroundColor: accent }}
                        className="h-2 w-2 shrink-0 rounded-[2px]"
                      />
                      <span className="truncate text-sm font-medium text-white">
                        {note.title || 'Untitled'}
                      </span>
                      <span className="text-xs text-[#8f96ab]">· {cls.name}</span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[#8f96ab]">{preview}</p>
                  </div>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-[#7c8399]" />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 3-Column Summary Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#242834] bg-[#13161f] px-4 py-3.5">
          <div className="text-xs text-[#8f96ab]">Active classes</div>
          <div className="mt-1 font-display text-2xl font-semibold text-white tabular-nums">
            {metrics.classCount}
          </div>
        </div>
        <div className="rounded-xl border border-[#242834] bg-[#13161f] px-4 py-3.5">
          <div className="text-xs text-[#8f96ab]">Saved notes &amp; worksheets</div>
          <div className="mt-1 font-display text-2xl font-semibold text-white tabular-nums">
            {metrics.totalNotes}
          </div>
        </div>
        <div className="rounded-xl border border-[#242834] bg-[#13161f] px-4 py-3.5">
          <div className="text-xs text-[#8f96ab]">Assignments</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-display text-2xl font-semibold text-white tabular-nums">
              {metrics.openAssignments}
            </span>
            <span className="text-xs text-[#8f96ab] tabular-nums">
              open · {metrics.completedAssignments} done
            </span>
          </div>
        </div>
      </div>

      {/* Main Two-Column Content */}
      <div className="mt-7 grid grid-cols-1 gap-7 xl:grid-cols-[1.65fr_1fr]">
        {/* Classes Grid */}
        <section>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">Your classes</h2>
            <span className="text-xs text-[#8f96ab]">Drag cards to reorder</span>
          </div>

          <div className="mt-3.5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {classes.map((c, index) => {
              const accent = CLASS_ACCENTS[index % CLASS_ACCENTS.length];
              const noteCount = c.notes.filter((n) => !n.assignment).length;
              const openAssignments = c.notes.filter(
                (n) => n.assignment && !n.done
              ).length;
              const isOver = dragOverId === c.id;

              return (
                <article
                  key={c.id}
                  draggable
                  onDragStart={(e) => {
                    setDraggedId(c.id);
                    e.dataTransfer.setData('text/plain', c.id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverId !== c.id) setDragOverId(c.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverId === c.id) setDragOverId(null);
                  }}
                  onDragEnd={() => {
                    setDraggedId(null);
                    setDragOverId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverId(null);
                    if (draggedId) onMoveClass(draggedId, index);
                    setDraggedId(null);
                  }}
                  style={{ borderTopColor: accent, borderTopWidth: '3px' }}
                  className={`flex flex-col justify-between rounded-xl border border-[#262b38] bg-[#161923] p-5 transition-colors ${
                    isOver ? 'outline-2 outline-dashed outline-[#7b6cf6]' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <span
                          className="cursor-grab text-[#6f768a] active:cursor-grabbing"
                          title="Drag to reorder"
                        >
                          <GripVertical className="h-4 w-4" />
                        </span>
                        <button
                          type="button"
                          title="Move earlier"
                          aria-label={`Move ${c.name} earlier`}
                          disabled={index === 0}
                          onClick={() => onMoveClass(c.id, index - 1)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#9ca3b8] transition-colors hover:bg-[#232733] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Move later"
                          aria-label={`Move ${c.name} later`}
                          disabled={index === classes.length - 1}
                          onClick={() => onMoveClass(c.id, index + 1)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#9ca3b8] transition-colors hover:bg-[#232733] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        title={`Rename ${c.name}`}
                        aria-label={`Rename ${c.name}`}
                        onClick={() => onRenameClass(c)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#9ca3b8] transition-colors hover:bg-[#232733] hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <h3 className="mt-3 truncate font-display text-xl font-semibold text-white">
                      {c.name}
                    </h3>
                    <p className="mt-1 text-xs text-[#8f96ab] tabular-nums">
                      <span>
                        {noteCount} {noteCount === 1 ? 'note' : 'notes'}
                      </span>
                      <span aria-hidden="true" className="mx-1.5">
                        ·
                      </span>
                      <span>{openAssignments} open assignments</span>
                    </p>
                  </div>

                  <div className="mt-5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenClassNotes(c)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#323746] bg-[#212636] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[#2a3044]"
                    >
                      Open notebook
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenClassAssignments(c)}
                      className="whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-transparent px-3 py-2 text-xs font-medium text-[#b5bac9] transition-colors hover:bg-[#212530] hover:text-white"
                    >
                      Assignments
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Right Activity Column: Upcoming Deadlines & Recent Notes */}
        <div className="space-y-6">
          <section className="rounded-xl border border-[#262b38] bg-[#161923] p-5">
            <h2 className="font-display text-base font-semibold text-white">
              Upcoming deadlines
            </h2>
            {upcomingAssignments.length === 0 ? (
              <p className="mt-3 text-sm text-[#8f96ab]">
                No open assignments across your classes.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[#252936]">
                {upcomingAssignments.slice(0, 6).map(({ cls, note, accent }) => (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => onOpenSpecificNote(cls.id, note.id)}
                    className="-mx-2 flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-[#212530]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Circle className="h-3.5 w-3.5 shrink-0 text-[#7c8399]" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-[#e9eaf0]">
                          {note.title || 'Untitled assignment'}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-[#8f96ab]">
                          <span
                            aria-hidden="true"
                            style={{ backgroundColor: accent }}
                            className="inline-block h-2 w-2 rounded-[2px]"
                          />
                          <span className="truncate">{cls.name}</span>
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs text-[#a1a8bc] tabular-nums">
                      {note.due ? note.due : 'No due date'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-[#262b38] bg-[#161923] p-5">
            <h2 className="font-display text-base font-semibold text-white">Recent notes</h2>
            <div className="mt-3 divide-y divide-[#252936]">
              {recentNotes.map(({ cls, note, accent }) => (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => onOpenSpecificNote(cls.id, note.id)}
                  className="-mx-2 flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-[#212530]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {note.assignment && note.done ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#249d84]" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#7c8399]" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[#e9eaf0]">
                        {note.title || 'Untitled lesson'}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-[#8f96ab]">
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: accent }}
                          className="inline-block h-2 w-2 rounded-[2px]"
                        />
                        <span className="truncate">{cls.name}</span>
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 text-xs text-[#8f96ab] tabular-nums">
                    {new Date(note.date).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
