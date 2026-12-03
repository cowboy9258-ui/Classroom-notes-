import React, { useRef } from 'react';
import {
  CheckSquare,
  Download,
  FolderUp,
  LayoutGrid,
  LogOut,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { ClassItem } from '../types';
import { CLASS_ACCENTS } from '../utils/storage';
import { GoogleSignInButton } from './GoogleSignInButton';

export type GlobalNavSection = 'overview' | 'all-assignments' | 'class';

interface SidebarProps {
  classes: ClassItem[];
  activeSection: GlobalNavSection;
  activeClassId: string;
  saveStatus: string;
  mobileOpen: boolean;
  googleUser: User | null;
  googleToken: string | null;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onCloseMobile: () => void;
  onSelectOverview: () => void;
  onSelectAllAssignments: () => void;
  onSelectGoogleDriveImport: () => void;
  onSelectClass: (classId: string) => void;
  onAddClass: () => void;
  onRenameClass: (cls: ClassItem) => void;
  onDeleteClass: (cls: ClassItem) => void;
  onBackupAll: () => void;
  onRestoreBackup: (file: File) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  classes,
  activeSection,
  activeClassId,
  saveStatus,
  mobileOpen,
  googleUser,
  googleToken,
  onGoogleSignIn,
  onGoogleSignOut,
  onCloseMobile,
  onSelectOverview,
  onSelectAllAssignments,
  onSelectGoogleDriveImport,
  onSelectClass,
  onAddClass,
  onRenameClass,
  onDeleteClass,
  onBackupAll,
  onRestoreBackup,
}) => {
  const restoreRef = useRef<HTMLInputElement>(null);

  const totalOpenAssignments = classes.reduce(
    (sum, c) => sum + c.notes.filter((n) => n.assignment && !n.done).length,
    0
  );

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#12151e] px-3.5 py-5">
      <div>
        <div className="flex items-center justify-between px-2">
          <div>
            <div className="font-display text-lg font-semibold tracking-tight text-white">
              Class Notes
            </div>
            <p className="mt-0.5 text-xs text-[#8f96ab]">Personal study studio</p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#8f96ab] hover:bg-[#212530] hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="mt-6 space-y-1" aria-label="Workspace navigation">
          <button
            type="button"
            onClick={() => {
              onSelectOverview();
              onCloseMobile();
            }}
            className={`flex w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors ${
              activeSection === 'overview'
                ? 'bg-[#6c5ce7] text-white'
                : 'text-[#c8cddb] hover:bg-[#1c202d] hover:text-white'
            }`}
          >
            <LayoutGrid className="h-4 w-4 shrink-0" />
            Overview
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectAllAssignments();
              onCloseMobile();
            }}
            className={`flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors ${
              activeSection === 'all-assignments'
                ? 'bg-[#6c5ce7] text-white'
                : 'text-[#c8cddb] hover:bg-[#1c202d] hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <CheckSquare className="h-4 w-4 shrink-0" />
              Assignments
            </span>
            <span
              className={`text-xs tabular-nums ${
                activeSection === 'all-assignments' ? 'text-white/90' : 'text-[#8f96ab]'
              }`}
            >
              {totalOpenAssignments}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectGoogleDriveImport();
              onCloseMobile();
            }}
            className="flex w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-left text-sm font-medium text-[#c8cddb] transition-colors hover:bg-[#1c202d] hover:text-white"
          >
            <FolderUp className="h-4 w-4 shrink-0" />
            Google Drive import
          </button>
        </nav>

        <div className="mt-7">
          <div className="flex items-center justify-between px-2.5">
            <span className="text-xs font-medium text-[#8f96ab]">Classes</span>
            <button
              type="button"
              onClick={onAddClass}
              title="Add class"
              aria-label="Add class"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#8f96ab] transition-colors hover:bg-[#212530] hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2 space-y-0.5">
            {classes.map((c, index) => {
              const isActive = activeSection === 'class' && c.id === activeClassId;
              const accent = CLASS_ACCENTS[index % CLASS_ACCENTS.length];
              const openCount = c.notes.filter((n) => n.assignment && !n.done).length;

              return (
                <div
                  key={c.id}
                  className={`group flex items-center gap-1 rounded-lg pr-1 transition-colors ${
                    isActive
                      ? 'bg-[#202433] text-white'
                      : 'text-[#c8cddb] hover:bg-[#1a1e2a] hover:text-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectClass(c.id);
                      onCloseMobile();
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-sm"
                  >
                    <span
                      aria-hidden="true"
                      style={{ backgroundColor: accent }}
                      className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                    />
                    <span className="truncate font-medium">{c.name}</span>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {openCount > 0 && (
                      <span className="px-1.5 text-xs text-[#8f96ab] tabular-nums group-hover:hidden">
                        {openCount}
                      </span>
                    )}
                    <button
                      type="button"
                      title={`Rename ${c.name}`}
                      aria-label={`Rename ${c.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRenameClass(c);
                      }}
                      className="hidden h-6 w-6 items-center justify-center rounded text-[#8f96ab] hover:bg-[#2b303e] hover:text-white group-hover:inline-flex"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    {classes.length > 1 && (
                      <button
                        type="button"
                        title={`Delete ${c.name}`}
                        aria-label={`Delete ${c.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteClass(c);
                        }}
                        className="hidden h-6 w-6 items-center justify-center rounded text-[#8f96ab] hover:bg-[#2b303e] hover:text-[#ff8595] group-hover:inline-flex"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onAddClass}
            className="mt-2 flex w-full items-center gap-2 whitespace-nowrap rounded-lg border border-dashed border-[#2c3140] px-2.5 py-2 text-xs font-medium text-[#8f96ab] transition-colors hover:border-[#6c5ce7] hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            New class
          </button>
        </div>
      </div>

      {/* Bottom Google Connection & Backup */}
      <div className="mt-6 space-y-3 border-t border-[#242834] pt-4">
        {googleToken && googleUser ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#252a38] bg-[#181c27] px-2.5 py-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-white">
                {googleUser.displayName || 'Google Connected'}
              </div>
              <div className="truncate text-[11px] text-[#8f96ab]">
                {googleUser.email}
              </div>
            </div>
            <button
              type="button"
              onClick={onGoogleSignOut}
              title="Sign out of Google"
              aria-label="Sign out of Google"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#8f96ab] transition-colors hover:bg-[#262b3a] hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <GoogleSignInButton
            onClick={onGoogleSignIn}
            label="Sign in with Google"
            className="h-9 w-full px-3 text-xs"
          />
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onBackupAll}
            className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2c3140] bg-[#181c27] px-2.5 py-1.5 text-xs font-medium text-[#d4d8e4] transition-colors hover:bg-[#232733]"
          >
            <Download className="h-3.5 w-3.5" />
            Backup
          </button>
          <button
            type="button"
            onClick={() => restoreRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2c3140] bg-[#181c27] px-2.5 py-1.5 text-xs font-medium text-[#d4d8e4] transition-colors hover:bg-[#232733]"
          >
            <Upload className="h-3.5 w-3.5" />
            Restore
          </button>
          <input
            ref={restoreRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onRestoreBackup(file);
              e.target.value = '';
            }}
          />
        </div>
        <p role="status" className="truncate px-1 text-[11px] text-[#7c8399]">
          {saveStatus}
        </p>
      </div>
    </div>
  );

  return (
    <>
      <aside className="no-print hidden w-[248px] shrink-0 border-r border-[#242834] lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{navContent}</div>
      </aside>

      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full w-[272px] border-r border-[#242834]">
            {navContent}
          </div>
        </div>
      )}
    </>
  );
};
