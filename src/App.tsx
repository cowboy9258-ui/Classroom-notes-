import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ClipboardList,
  Download,
  FileImage,
  FileText,
  FolderUp,
  Menu,
  Mic,
  PanelLeft,
  Plus,
  ScanLine,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AiSourceAsset, AppState, ClassItem, NoteItem, PaperField } from './types';
import {
  CLASS_ACCENTS,
  createFreshNote,
  isValidState,
  loadInitialState,
  saveStateToBrowser,
  triggerFileDownload,
  uid,
} from './utils/storage';
import {
  appendToNoteHtml,
  noteHtmlToPlainText,
  plainTextToNoteHtml,
} from './utils/richText';
import { requestGeminiStudyNotes } from './utils/studyNotesApi';
import {
  clearGoogleAccessToken,
  initGoogleAuth,
  signInWithGoogle,
  signOutGoogle,
} from './utils/googleAuth';
import { Sidebar, type GlobalNavSection } from './components/Sidebar';
import { HomeView } from './components/HomeView';
import { ClassNotesIndex } from './components/ClassNotesIndex';
import { DocsEditor } from './components/DocsEditor';
import { MaterialImporter } from './components/MaterialImporter';
import { LectureRecorder } from './components/LectureRecorder';
import { FillableWorksheet } from './components/FillableWorksheet';
import { AssignmentsPanel } from './components/AssignmentsPanel';
import { ScanPaperPanel } from './components/ScanPaperPanel';
import { ClassEditorModal } from './components/ClassEditorModal';
import { ConfirmModal } from './components/ConfirmModal';
import {
  GoogleExportModal,
  type GoogleExportTarget,
} from './components/GoogleExportModal';

type ClassTab = 'notes' | 'assignments' | 'scan';
type DocumentSubPage = 'document' | 'import' | 'audio' | 'worksheet';

export default function App() {
  const [state, setState] = useState<AppState>(() => loadInitialState());
  const [activeSection, setActiveSection] = useState<GlobalNavSection>('overview');
  const [classTab, setClassTab] = useState<ClassTab>('notes');
  const [docPage, setDocPage] = useState<DocumentSubPage>('document');
  const [notesListOpen, setNotesListOpen] = useState(true);
  const [paperLight, setPaperLight] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [recording, setRecording] = useState(false);
  const [saveStatus, setSaveStatus] = useState('Saved in this browser');
  const [aiSources, setAiSources] = useState<Record<string, AiSourceAsset>>({});
  const [justInsertedStudyNotes, setJustInsertedStudyNotes] = useState(false);
  const [docGeminiBusy, setDocGeminiBusy] = useState(false);
  const [docGeminiError, setDocGeminiError] = useState('');

  // Google Workspace Auth (in-memory access token only)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [googleExportOpen, setGoogleExportOpen] = useState(false);
  const [googleExportTarget, setGoogleExportTarget] =
    useState<GoogleExportTarget>('doc-direct');

  // Modals
  const [classEditorOpen, setClassEditorOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassItem | null>(null);
  const [pendingDeleteNoteId, setPendingDeleteNoteId] = useState<string | null>(null);
  const [pendingDeleteClass, setPendingDeleteClass] = useState<ClassItem | null>(null);
  const [pendingRestoreState, setPendingRestoreState] = useState<AppState | null>(null);
  const [recordingNoticeOpen, setRecordingNoticeOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (user, token) => {
        setGoogleUser(user);
        setGoogleToken(token);
      },
      (user) => {
        setGoogleUser(user);
        setGoogleToken(null);
      }
    );
    return unsubscribe;
  }, []);

  const handleGoogleSignIn = useCallback(async (): Promise<string | null> => {
    const result = await signInWithGoogle();
    setGoogleUser(result.user);
    setGoogleToken(result.accessToken);
    return result.accessToken;
  }, []);

  const handleGoogleSignOut = useCallback(async () => {
    await signOutGoogle();
    setGoogleUser(null);
    setGoogleToken(null);
  }, []);

  const handleGoogleTokenExpired = useCallback(() => {
    clearGoogleAccessToken();
    setGoogleToken(null);
  }, []);

  const activeClassIndex = useMemo(() => {
    const idx = state.classes.findIndex((c) => c.id === state.active);
    return idx >= 0 ? idx : 0;
  }, [state.classes, state.active]);

  const activeClass = state.classes[activeClassIndex] || state.classes[0];
  const activeClassAccent = CLASS_ACCENTS[activeClassIndex % CLASS_ACCENTS.length];

  const activeNote = useMemo(
    () =>
      activeClass.notes.find((n) => n.id === state.note) || activeClass.notes[0],
    [activeClass, state.note]
  );

  useEffect(() => {
    if (docPage === 'worksheet' && !(activeNote.paperImages?.length ?? 0)) {
      setDocPage('document');
    }
  }, [docPage, activeNote.paperImages]);

  const persistState = useCallback((nextState: AppState) => {
    const ok = saveStateToBrowser(nextState);
    setSaveStatus(
      ok
        ? 'Saved in this browser'
        : 'Storage unavailable or full — download a backup'
    );
  }, []);

  useEffect(() => {
    persistState(state);
  }, [state, persistState]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) persistState(state);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [state, persistState]);

  const guardRecording = (): boolean => {
    if (recording) {
      setRecordingNoticeOpen(true);
      return true;
    }
    return false;
  };

  const updateNoteById = useCallback(
    (noteId: string, updater: (prev: NoteItem) => NoteItem) => {
      setState((prev) => ({
        ...prev,
        classes: prev.classes.map((c) => ({
          ...c,
          notes: c.notes.map((n) => (n.id === noteId ? updater(n) : n)),
        })),
      }));
    },
    []
  );

  const openClassWorkspace = (
    classId: string,
    tab: ClassTab = 'notes',
    noteId?: string,
    subPage: DocumentSubPage = 'document'
  ) => {
    if (guardRecording()) return;
    const target = state.classes.find((c) => c.id === classId);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      active: target.id,
      note: noteId || target.notes[0].id,
    }));
    setActiveSection('class');
    setClassTab(tab);
    setDocPage(subPage);
  };

  const handleMoveClass = (id: string, targetIndex: number) => {
    setState((prev) => {
      const fromIndex = prev.classes.findIndex((c) => c.id === id);
      if (
        fromIndex < 0 ||
        targetIndex < 0 ||
        targetIndex >= prev.classes.length ||
        fromIndex === targetIndex
      ) {
        return prev;
      }
      const nextClasses = [...prev.classes];
      const [moved] = nextClasses.splice(fromIndex, 1);
      nextClasses.splice(targetIndex, 0, moved);
      return { ...prev, classes: nextClasses };
    });
  };

  const handleOpenClassEditor = (cls: ClassItem | null = null) => {
    if (guardRecording()) return;
    setEditingClass(cls);
    setClassEditorOpen(true);
  };

  const handleSaveClass = (name: string) => {
    if (editingClass) {
      setState((prev) => ({
        ...prev,
        classes: prev.classes.map((c) =>
          c.id === editingClass.id ? { ...c, name } : c
        ),
      }));
    } else {
      const newClass: ClassItem = {
        id: uid(),
        name,
        notes: [createFreshNote()],
      };
      setState((prev) => ({
        ...prev,
        classes: [...prev.classes, newClass],
      }));
    }
    setClassEditorOpen(false);
    setEditingClass(null);
  };

  const handleConfirmDeleteClass = () => {
    if (!pendingDeleteClass || state.classes.length <= 1) {
      setPendingDeleteClass(null);
      return;
    }
    const removeId = pendingDeleteClass.id;
    setPendingDeleteClass(null);
    setState((prev) => {
      const remaining = prev.classes.filter((c) => c.id !== removeId);
      const nextActive =
        prev.active === removeId
          ? remaining[0]
          : remaining.find((c) => c.id === prev.active) || remaining[0];
      return {
        classes: remaining,
        active: nextActive.id,
        note: nextActive.notes[0].id,
      };
    });
  };

  const handleCreateNewNote = () => {
    if (guardRecording()) return;
    const fresh = createFreshNote();
    setState((prev) => ({
      ...prev,
      note: fresh.id,
      classes: prev.classes.map((c) =>
        c.id === activeClass.id ? { ...c, notes: [fresh, ...c.notes] } : c
      ),
    }));
    setActiveSection('class');
    setClassTab('notes');
    setDocPage('document');
  };

  const handleConfirmDeleteNote = () => {
    const targetId = pendingDeleteNoteId;
    setPendingDeleteNoteId(null);
    if (!targetId || guardRecording()) return;

    setState((prev) => {
      let nextNoteId = prev.note;
      const nextClasses = prev.classes.map((c) => {
        if (!c.notes.some((n) => n.id === targetId)) return c;
        const remaining = c.notes.filter((n) => n.id !== targetId);
        const finalNotes = remaining.length > 0 ? remaining : [createFreshNote()];
        if (c.id === prev.active && prev.note === targetId) {
          nextNoteId = finalNotes[0].id;
        }
        return { ...c, notes: finalNotes };
      });
      return { ...prev, classes: nextClasses, note: nextNoteId };
    });
  };

  const handleExportNoteTxt = () => {
    const plainNotes = noteHtmlToPlainText(activeNote.notes);
    const content = `${activeClass.name} — ${activeNote.title}\n\n${plainNotes}\n\nLECTURE TRANSCRIPT\n${activeNote.transcript}\n\nSOURCE MATERIAL\n${activeNote.source}`;
    triggerFileDownload(
      content,
      `${activeNote.title || 'note'}.txt`,
      'text/plain'
    );
  };

  const handleBackupAll = () => {
    triggerFileDownload(
      JSON.stringify(state, null, 2),
      'class-notes-backup.json',
      'application/json'
    );
  };

  const handleRestoreFile = async (file: File) => {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isValidState(parsed)) {
        throw new Error('Invalid backup');
      }
      setPendingRestoreState(parsed);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Invalid JSON file';
      setSaveStatus(`Restore failed: ${message}`);
    }
  };

  const handleConfirmRestore = () => {
    if (!pendingRestoreState) return;
    const targetClass =
      pendingRestoreState.classes.find((c) => c.id === pendingRestoreState.active) ||
      pendingRestoreState.classes[0];
    const targetNote =
      targetClass.notes.find((n) => n.id === pendingRestoreState.note) ||
      targetClass.notes[0];
    setState({
      classes: pendingRestoreState.classes,
      active: targetClass.id,
      note: targetNote.id,
    });
    setPendingRestoreState(null);
    setActiveSection('overview');
  };

  const handleCreateAssignment = (classId: string, title: string, due: string) => {
    if (guardRecording()) return;
    const fresh = createFreshNote({
      title,
      assignment: true,
      done: false,
      due,
    });
    setState((prev) => ({
      ...prev,
      classes: prev.classes.map((c) =>
        c.id === classId ? { ...c, notes: [fresh, ...c.notes] } : c
      ),
    }));
  };

  const handleSaveScannedWorksheet = ({
    classId,
    title,
    paperImages,
    text,
    generatedStudyNotesHtml,
    mode,
  }: {
    classId: string;
    title: string;
    paperImages: string[];
    text: string;
    generatedStudyNotesHtml?: string;
    mode: 'full' | 'study';
  }) => {
    const notesContent =
      mode === 'study' && generatedStudyNotesHtml
        ? text
          ? `${plainTextToNoteHtml(generatedStudyNotesHtml)}<hr /><h3>Original Text</h3>${plainTextToNoteHtml(text)}`
          : plainTextToNoteHtml(generatedStudyNotesHtml)
        : text
          ? plainTextToNoteHtml(text)
          : '';

    const fresh = createFreshNote({
      title,
      paperImages,
      paperFields: [],
      source: text,
      notes: notesContent,
    });

    setState((prev) => ({
      ...prev,
      active: classId,
      note: fresh.id,
      classes: prev.classes.map((c) =>
        c.id === classId ? { ...c, notes: [fresh, ...c.notes] } : c
      ),
    }));

    setActiveSection('class');
    setClassTab('notes');
    setDocPage(paperImages.length ? 'worksheet' : 'document');
  };

  const deliverNotesToDocument = ({
    targetNoteId,
    content,
    createNewPage,
    newPageTitle,
    sourceText,
    assets,
  }: {
    targetNoteId: string;
    content: string;
    createNewPage: boolean;
    newPageTitle?: string;
    sourceText?: string;
    assets?: AiSourceAsset | null;
  }) => {
    if (!content.trim()) return;
    setDocGeminiError('');

    if (createNewPage) {
      const fresh = createFreshNote({
        title: newPageTitle || 'Imported Study Notes',
        notes: plainTextToNoteHtml(content),
        source: sourceText || '',
      });
      setState((prev) => ({
        ...prev,
        note: fresh.id,
        classes: prev.classes.map((c) =>
          c.id === activeClass.id ? { ...c, notes: [fresh, ...c.notes] } : c
        ),
      }));
      if (assets) {
        setAiSources((prev) => ({ ...prev, [fresh.id]: assets }));
      }
    } else {
      updateNoteById(targetNoteId, (n) => ({
        ...n,
        notes: appendToNoteHtml(n.notes, content),
      }));
    }

    setDocPage('document');
    setJustInsertedStudyNotes(true);
    setTimeout(() => {
      document
        .getElementById('noteEditor')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    setTimeout(() => setJustInsertedStudyNotes(false), 4500);
  };

  const handleGenerateStudyNotesFromHeader = async () => {
    const noteSnapshot = activeNote;
    const assets = aiSources[noteSnapshot.id] || {};
    const docPlain = noteHtmlToPlainText(noteSnapshot.notes).trim();
    const combinedText = [
      noteSnapshot.source.trim()
        ? `SOURCE MATERIAL:\n${noteSnapshot.source.trim()}`
        : '',
      noteSnapshot.transcript.trim()
        ? `LECTURE TRANSCRIPT:\n${noteSnapshot.transcript.trim()}`
        : '',
      docPlain ? `CURRENT NOTES:\n${docPlain}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const images = [
      ...(assets.images || []),
      ...(noteSnapshot.paperImages || []),
    ].slice(0, 12);

    if (!combinedText && !assets.pdf && images.length === 0) {
      setDocGeminiError(
        'Write notes, import from Google Drive, record audio, or scan a paper first.'
      );
      return;
    }

    setDocGeminiBusy(true);
    setDocGeminiError('');
    try {
      const notes = await requestGeminiStudyNotes({
        text: combinedText,
        images,
        pdf: assets.pdf,
        kind: noteSnapshot.source.trim() || assets.pdf ? 'source' : 'document',
      });
      deliverNotesToDocument({
        targetNoteId: noteSnapshot.id,
        content: notes,
        createNewPage: false,
      });
    } catch (err: unknown) {
      setDocGeminiError(
        err instanceof Error ? err.message : 'Gemini study notes failed.'
      );
    } finally {
      setDocGeminiBusy(false);
    }
  };

  const formattedDate = useMemo(() => {
    try {
      return new Date(activeNote.date).toLocaleDateString(undefined, {
        dateStyle: 'long',
      });
    } catch {
      return '';
    }
  }, [activeNote.date]);

  return (
    <div className="flex min-h-screen bg-[#0b0d12] text-[#e9eaf0]">
      <Sidebar
        classes={state.classes}
        activeSection={activeSection}
        activeClassId={activeClass.id}
        saveStatus={saveStatus}
        mobileOpen={mobileNavOpen}
        googleUser={googleUser}
        googleToken={googleToken}
        onGoogleSignIn={() => {
          handleGoogleSignIn().catch(() => {});
        }}
        onGoogleSignOut={() => {
          handleGoogleSignOut().catch(() => {});
        }}
        onCloseMobile={() => setMobileNavOpen(false)}
        onSelectOverview={() => {
          if (!guardRecording()) setActiveSection('overview');
        }}
        onSelectAllAssignments={() => {
          if (!guardRecording()) setActiveSection('all-assignments');
        }}
        onSelectGoogleDriveImport={() =>
          openClassWorkspace(activeClass.id, 'notes', activeNote.id, 'import')
        }
        onSelectClass={(classId) => openClassWorkspace(classId, 'notes')}
        onAddClass={() => handleOpenClassEditor(null)}
        onRenameClass={(cls) => handleOpenClassEditor(cls)}
        onDeleteClass={(cls) => {
          if (!guardRecording()) setPendingDeleteClass(cls);
        }}
        onBackupAll={handleBackupAll}
        onRestoreBackup={handleRestoreFile}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Navigation Bar */}
        <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b border-[#242834] bg-[#12151e]/95 px-4 py-2.5 backdrop-blur-xs lg:hidden">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#2c3140] bg-[#181c27] text-white"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="font-display truncate px-2 text-base font-semibold text-white">
            {activeSection === 'class'
              ? activeClass.name
              : activeSection === 'all-assignments'
                ? 'Assignments'
                : 'Class Notes'}
          </span>
          <button
            type="button"
            onClick={
              activeSection === 'class'
                ? handleCreateNewNote
                : () => handleOpenClassEditor(null)
            }
            className="whitespace-nowrap rounded-lg bg-[#6c5ce7] px-3 py-1.5 text-xs font-medium text-white"
          >
            {activeSection === 'class' ? '+ Note' : '+ Class'}
          </button>
        </header>

        <main className="flex-1">
          {activeSection === 'overview' && (
            <HomeView
              classes={state.classes}
              googleConnected={Boolean(googleToken)}
              onAddClass={() => handleOpenClassEditor(null)}
              onRenameClass={(cls) => handleOpenClassEditor(cls)}
              onMoveClass={handleMoveClass}
              onOpenClassNotes={(cls) => openClassWorkspace(cls.id, 'notes')}
              onOpenClassAssignments={(cls) =>
                openClassWorkspace(cls.id, 'assignments')
              }
              onOpenSpecificNote={(classId, noteId) =>
                openClassWorkspace(classId, 'notes', noteId, 'document')
              }
              onOpenQuickScan={() => openClassWorkspace(activeClass.id, 'scan')}
              onOpenDriveImport={() =>
                openClassWorkspace(activeClass.id, 'notes', activeNote.id, 'import')
              }
            />
          )}

          {activeSection === 'all-assignments' && (
            <div className="mx-auto w-full max-w-[1060px] px-4 py-6 sm:px-8 lg:py-9">
              <div className="mb-6">
                <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                  Assignments
                </h1>
                <p className="mt-1 text-sm text-[#8f96ab]">
                  Every upcoming task and completed assignment across your classes.
                </p>
              </div>
              <AssignmentsPanel
                mode="all-classes"
                classes={state.classes}
                activeClassId={activeClass.id}
                onCreateAssignment={handleCreateAssignment}
                onToggleDone={(noteId, done) =>
                  updateNoteById(noteId, (n) => ({ ...n, done }))
                }
                onChangeDue={(noteId, due) =>
                  updateNoteById(noteId, (n) => ({ ...n, due }))
                }
                onDeleteAssignment={(noteId) => {
                  if (!guardRecording()) setPendingDeleteNoteId(noteId);
                }}
                onOpenAssignmentNote={(classId, noteId) =>
                  openClassWorkspace(classId, 'notes', noteId, 'document')
                }
              />
            </div>
          )}

          {activeSection === 'class' && (
            <div className="mx-auto flex w-full max-w-[1520px] flex-col px-4 py-4 sm:px-6 lg:py-5">
              {/* Class Top Bar */}
              <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-[#242834] pb-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: activeClassAccent }}
                    className="h-3.5 w-3.5 shrink-0 rounded-[4px]"
                  />
                  <h1 className="truncate font-display text-xl font-semibold tracking-tight text-white sm:text-2xl">
                    {activeClass.name}
                  </h1>
                </div>

                <div
                  role="tablist"
                  aria-label="Class workspace sections"
                  className="flex items-center gap-1 rounded-lg border border-[#282c38] bg-[#12151e] p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={classTab === 'notes'}
                    onClick={() => setClassTab('notes')}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      classTab === 'notes'
                        ? 'bg-[#6c5ce7] text-white'
                        : 'text-[#9ca3b8] hover:text-white'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Notebook
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={classTab === 'assignments'}
                    onClick={() => setClassTab('assignments')}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      classTab === 'assignments'
                        ? 'bg-[#6c5ce7] text-white'
                        : 'text-[#9ca3b8] hover:text-white'
                    }`}
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    Assignments
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={classTab === 'scan'}
                    onClick={() => setClassTab('scan')}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      classTab === 'scan'
                        ? 'bg-[#6c5ce7] text-white'
                        : 'text-[#9ca3b8] hover:text-white'
                    }`}
                  >
                    <ScanLine className="h-3.5 w-3.5" />
                    Scan worksheet
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {classTab === 'notes' && (
                    <button
                      type="button"
                      onClick={() => setNotesListOpen((v) => !v)}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        notesListOpen
                          ? 'border-[#383f54] bg-[#1d2230] text-white'
                          : 'border-[#2c3140] bg-[#161923] text-[#c8cddb] hover:bg-[#202433]'
                      }`}
                    >
                      <PanelLeft className="h-3.5 w-3.5" />
                      Notes list
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCreateNewNote}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#5b4bd4]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New page
                  </button>
                </div>
              </div>

              {/* Tab Content */}
              <div className="mt-4">
                {classTab === 'notes' && (
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                    {notesListOpen && (
                      <div className="no-print">
                        <ClassNotesIndex
                          notes={activeClass.notes}
                          activeNoteId={activeNote.id}
                          onSelectNote={(noteId) => {
                            if (guardRecording()) return;
                            setState((prev) => ({ ...prev, note: noteId }));
                          }}
                          onCreateNote={handleCreateNewNote}
                        />
                      </div>
                    )}

                    {/* Main Document & Sub-Pages Studio */}
                    <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#262b38] bg-[#161923]">
                      {/* Row 1: Clean Document Header Bar */}
                      <div className="no-print flex flex-wrap items-center justify-between gap-2.5 border-b border-[#252a38] bg-[#12151e] px-4 py-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <FileText className="h-4 w-4 shrink-0 text-[#8978f5]" />
                          <span className="truncate font-medium text-sm text-white">
                            {activeNote.title || 'Untitled document'}
                          </span>
                          <span className="hidden text-xs text-[#7c8399] sm:inline">
                            · {formattedDate}
                          </span>
                          {justInsertedStudyNotes && (
                            <span className="whitespace-nowrap text-xs font-medium text-[#b9aaff]">
                              · Study notes added by Gemini
                            </span>
                          )}
                          {docGeminiError && (
                            <span className="truncate text-xs text-[#ff8595]">
                              · {docGeminiError}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={docGeminiBusy}
                            onClick={handleGenerateStudyNotesFromHeader}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#5b4bd4] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            {docGeminiBusy ? 'Generating…' : 'Generate study notes'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGoogleExportTarget('doc-direct');
                              setGoogleExportOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-[#1c2130] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#262d40]"
                          >
                            <Share2 className="h-3.5 w-3.5 text-[#8978f5]" />
                            Save to Google
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaperLight((v) => !v)}
                            className="whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-[#181c27] px-2.5 py-1.5 text-xs font-medium text-[#d4d8e4] transition-colors hover:bg-[#222736]"
                          >
                            {paperLight ? 'Dark page' : 'White page'}
                          </button>
                          <button
                            type="button"
                            onClick={handleExportNoteTxt}
                            title="Download .txt"
                            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-[#181c27] px-2.5 py-1.5 text-xs font-medium text-[#d4d8e4] transition-colors hover:bg-[#222736]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            .txt
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!guardRecording()) {
                                setPendingDeleteNoteId(activeNote.id);
                              }
                            }}
                            title="Delete page"
                            aria-label="Delete page"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#2c3140] bg-[#181c27] text-[#ff8595] transition-colors hover:bg-[#2b2229]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Row 2: Pages Strip RIGHT UNDER the Document Header Bar */}
                      <div
                        role="tablist"
                        aria-label="Document pages"
                        className="no-print flex flex-wrap items-center gap-1.5 border-b border-[#252a38] bg-[#151823] px-4 py-2"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={docPage === 'document'}
                          onClick={() => setDocPage('document')}
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                            docPage === 'document'
                              ? 'bg-[#2a3042] text-white'
                              : 'text-[#9ca3b8] hover:bg-[#1d2130] hover:text-white'
                          }`}
                        >
                          <FileText className="h-3.5 w-3.5 text-[#8978f5]" />
                          Document
                        </button>

                        <button
                          type="button"
                          role="tab"
                          aria-selected={docPage === 'import'}
                          onClick={() => setDocPage('import')}
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                            docPage === 'import'
                              ? 'bg-[#2a3042] text-white'
                              : 'text-[#9ca3b8] hover:bg-[#1d2130] hover:text-white'
                          }`}
                        >
                          <FolderUp className="h-3.5 w-3.5 text-[#34d399]" />
                          Import &amp; Study Notes
                          {activeNote.source.trim() && (
                            <span className="text-[11px] text-[#8f96ab] tabular-nums">
                              · {Math.max(1, Math.round(activeNote.source.trim().length / 1000))}k
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          role="tab"
                          aria-selected={docPage === 'audio'}
                          onClick={() => setDocPage('audio')}
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                            docPage === 'audio'
                              ? 'bg-[#2a3042] text-white'
                              : 'text-[#9ca3b8] hover:bg-[#1d2130] hover:text-white'
                          }`}
                        >
                          <Mic
                            className={`h-3.5 w-3.5 ${
                              recording ? 'text-[#ff8595]' : 'text-[#f5b759]'
                            }`}
                          />
                          {recording ? 'Audio Listener · Recording…' : 'Audio Listener'}
                          {!recording && activeNote.transcript.trim() && (
                            <span className="text-[11px] text-[#8f96ab] tabular-nums">
                              · {activeNote.transcript.trim().split(/\s+/).length}w
                            </span>
                          )}
                        </button>

                        {(activeNote.paperImages?.length ?? 0) > 0 && (
                          <button
                            type="button"
                            role="tab"
                            aria-selected={docPage === 'worksheet'}
                            onClick={() => setDocPage('worksheet')}
                            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                              docPage === 'worksheet'
                                ? 'bg-[#2a3042] text-white'
                                : 'text-[#9ca3b8] hover:bg-[#1d2130] hover:text-white'
                            }`}
                          >
                            <FileImage className="h-3.5 w-3.5 text-[#60a5fa]" />
                            Worksheet ({activeNote.paperImages?.length})
                          </button>
                        )}
                      </div>

                      {/* Sub-Page Viewport */}
                      {docPage === 'document' && (
                        <DocsEditor
                          noteId={activeNote.id}
                          title={activeNote.title}
                          content={activeNote.notes}
                          paperLight={paperLight}
                          onTitleChange={(nextTitle) =>
                            updateNoteById(activeNote.id, (n) => ({
                              ...n,
                              title: nextTitle,
                            }))
                          }
                          onContentChange={(htmlContent) =>
                            updateNoteById(activeNote.id, (n) => ({
                              ...n,
                              notes: htmlContent,
                            }))
                          }
                          onTogglePaperLight={() => setPaperLight((v) => !v)}
                          onCreateNewNote={handleCreateNewNote}
                          onExportTxt={handleExportNoteTxt}
                          onGenerateStudyNotes={handleGenerateStudyNotesFromHeader}
                          onOpenGoogleExport={(target) => {
                            setGoogleExportTarget(target);
                            setGoogleExportOpen(true);
                          }}
                        />
                      )}

                      {docPage === 'import' && (
                        <MaterialImporter
                          noteId={activeNote.id}
                          source={activeNote.source}
                          aiAssets={aiSources[activeNote.id]}
                          googleToken={googleToken}
                          googleUserEmail={googleUser?.email || null}
                          onGoogleSignIn={handleGoogleSignIn}
                          onTokenExpired={handleGoogleTokenExpired}
                          onSourceChange={(noteId, nextSource) =>
                            updateNoteById(noteId, (n) => ({
                              ...n,
                              source: nextSource,
                            }))
                          }
                          onSetAiAssets={(noteId, assets) =>
                            setAiSources((prev) => {
                              const next = { ...prev };
                              if (assets) next[noteId] = assets;
                              else delete next[noteId];
                              return next;
                            })
                          }
                          onDeliverNotesToDoc={deliverNotesToDocument}
                        />
                      )}

                      {docPage === 'audio' && (
                        <LectureRecorder
                          noteId={activeNote.id}
                          transcript={activeNote.transcript}
                          recording={recording}
                          onRecordingChange={setRecording}
                          onTranscriptChange={(noteId, nextTranscript) =>
                            updateNoteById(noteId, (n) => ({
                              ...n,
                              transcript: nextTranscript,
                            }))
                          }
                          onDeliverNotesToDoc={deliverNotesToDocument}
                        />
                      )}

                      {docPage === 'worksheet' &&
                        (activeNote.paperImages?.length ?? 0) > 0 && (
                          <div className="p-5">
                            <FillableWorksheet
                              title={activeNote.title}
                              paperImages={activeNote.paperImages || []}
                              paperFields={activeNote.paperFields || []}
                              onAddField={(field: PaperField) =>
                                updateNoteById(activeNote.id, (n) => ({
                                  ...n,
                                  paperFields: [...(n.paperFields || []), field],
                                }))
                              }
                              onUpdateFieldText={(index: number, text: string) =>
                                updateNoteById(activeNote.id, (n) => ({
                                  ...n,
                                  paperFields: (n.paperFields || []).map((f, i) =>
                                    i === index ? { ...f, text } : f
                                  ),
                                }))
                              }
                              onRemoveLastField={() =>
                                updateNoteById(activeNote.id, (n) => ({
                                  ...n,
                                  paperFields: (n.paperFields || []).slice(0, -1),
                                }))
                              }
                            />
                          </div>
                        )}
                    </section>
                  </div>
                )}

                {classTab === 'assignments' && (
                  <AssignmentsPanel
                    mode="single-class"
                    classes={state.classes}
                    activeClassId={activeClass.id}
                    onCreateAssignment={handleCreateAssignment}
                    onToggleDone={(noteId, done) =>
                      updateNoteById(noteId, (n) => ({ ...n, done }))
                    }
                    onChangeDue={(noteId, due) =>
                      updateNoteById(noteId, (n) => ({ ...n, due }))
                    }
                    onDeleteAssignment={(noteId) => {
                      if (!guardRecording()) setPendingDeleteNoteId(noteId);
                    }}
                    onOpenAssignmentNote={(classId, noteId) =>
                      openClassWorkspace(classId, 'notes', noteId, 'document')
                    }
                  />
                )}

                {classTab === 'scan' && (
                  <ScanPaperPanel
                    classes={state.classes}
                    activeClassId={activeClass.id}
                    onSaveWorksheet={handleSaveScannedWorksheet}
                  />
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      <GoogleExportModal
        open={googleExportOpen}
        initialTarget={googleExportTarget}
        note={activeNote}
        aiAssets={aiSources[activeNote.id]}
        googleToken={googleToken}
        googleUserEmail={googleUser?.email || null}
        onGoogleSignIn={handleGoogleSignIn}
        onTokenExpired={handleGoogleTokenExpired}
        onClose={() => setGoogleExportOpen(false)}
      />

      <ClassEditorModal
        open={classEditorOpen}
        editingClass={editingClass}
        onClose={() => {
          setClassEditorOpen(false);
          setEditingClass(null);
        }}
        onSave={handleSaveClass}
      />

      <ConfirmModal
        open={!!pendingDeleteNoteId}
        title="Delete entry"
        message="Delete this note or assignment permanently? This cannot be undone."
        confirmLabel="Delete"
        danger
        onConfirm={handleConfirmDeleteNote}
        onCancel={() => setPendingDeleteNoteId(null)}
      />

      <ConfirmModal
        open={!!pendingDeleteClass}
        title="Delete class"
        message={`Delete "${pendingDeleteClass?.name}" and all of its notes and assignments? This cannot be undone.`}
        confirmLabel="Delete class"
        danger
        onConfirm={handleConfirmDeleteClass}
        onCancel={() => setPendingDeleteClass(null)}
      />

      <ConfirmModal
        open={!!pendingRestoreState}
        title="Restore backup"
        message="Replace your current classes and notes with this backup?"
        confirmLabel="Restore backup"
        onConfirm={handleConfirmRestore}
        onCancel={() => setPendingRestoreState(null)}
      />

      <ConfirmModal
        open={recordingNoticeOpen}
        title="Recording in progress"
        message="Stop the lecture recording before switching classes, switching notes, or leaving this page."
        confirmLabel="Got it"
        hideCancel
        onConfirm={() => setRecordingNoticeOpen(false)}
        onCancel={() => setRecordingNoticeOpen(false)}
      />
    </div>
  );
}
