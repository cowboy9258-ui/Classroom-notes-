import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Layers,
  Presentation,
  Sparkles,
  X,
} from 'lucide-react';
import type { AiSourceAsset, NoteItem } from '../types';
import { noteHtmlToPlainText } from '../utils/richText';
import {
  createGoogleDocProject,
  createGoogleSlidesProject,
  GoogleAuthExpiredError,
} from '../utils/googleWorkspace';
import {
  requestGeminiSlidesPlan,
  requestGeminiStudyNotes,
} from '../utils/studyNotesApi';
import { GoogleSignInButton } from './GoogleSignInButton';

export type GoogleExportTarget = 'doc-direct' | 'doc-study' | 'slides-notes' | 'slides-cards';

interface GoogleExportModalProps {
  open: boolean;
  initialTarget?: GoogleExportTarget;
  note: NoteItem;
  aiAssets: AiSourceAsset | undefined;
  googleToken: string | null;
  googleUserEmail: string | null;
  onGoogleSignIn: () => Promise<string | null>;
  onTokenExpired: () => void;
  onClose: () => void;
}

export const GoogleExportModal: React.FC<GoogleExportModalProps> = ({
  open,
  initialTarget = 'doc-direct',
  note,
  aiAssets,
  googleToken,
  googleUserEmail,
  onGoogleSignIn,
  onTokenExpired,
  onClose,
}) => {
  const [target, setTarget] = useState<GoogleExportTarget>(initialTarget);
  const [projectTitle, setProjectTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [createdResult, setCreatedResult] = useState<{
    kind: 'Google Docs' | 'Google Slides';
    title: string;
    url: string;
    slideCount?: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setTarget(initialTarget);
      const baseTitle = note.title?.trim() || 'Class Notes';
      setProjectTitle(
        initialTarget === 'slides-cards'
          ? `${baseTitle} — Note Cards`
          : baseTitle
      );
      setError('');
      setCreatedResult(null);
      setBusy(false);
    }
  }, [open, initialTarget, note.id, note.title]);

  const handleSelectTarget = (nextTarget: GoogleExportTarget) => {
    setTarget(nextTarget);
    setCreatedResult(null);
    setError('');
    const base = note.title?.trim() || 'Class Notes';
    if (nextTarget === 'slides-cards' && !projectTitle.includes('Note Cards')) {
      setProjectTitle(`${base} — Note Cards`);
    } else if (nextTarget !== 'slides-cards' && projectTitle === `${base} — Note Cards`) {
      setProjectTitle(base);
    }
  };

  if (!open) return null;

  const docPlain = noteHtmlToPlainText(note.notes).trim();
  const combinedText = [
    docPlain,
    note.source.trim() ? `SOURCE MATERIAL:\n${note.source.trim()}` : '',
    note.transcript.trim() ? `LECTURE TRANSCRIPT:\n${note.transcript.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const images = [...(aiAssets?.images || []), ...(note.paperImages || [])].slice(0, 12);
  const hasMaterial = Boolean(combinedText || aiAssets?.pdf || images.length > 0);

  const handleCreateProject = async () => {
    setError('');
    setCreatedResult(null);

    let token = googleToken;
    if (!token) {
      try {
        token = await onGoogleSignIn();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
        return;
      }
    }
    if (!token) return;

    if (!hasMaterial) {
      setError('Add notes, import material, or record a lecture first.');
      return;
    }

    setBusy(true);
    try {
      const cleanTitle = projectTitle.trim() || note.title?.trim() || 'Class Notes';

      if (target === 'doc-direct' || target === 'doc-study') {
        let htmlToPush = note.notes;
        if (target === 'doc-study' || !docPlain) {
          htmlToPush = await requestGeminiStudyNotes({
            text: combinedText,
            images,
            pdf: aiAssets?.pdf,
            kind: note.source.trim() ? 'source' : 'document',
          });
        }
        const created = await createGoogleDocProject({
          token,
          title: cleanTitle,
          htmlContent: htmlToPush,
        });
        setCreatedResult({
          kind: 'Google Docs',
          title: created.title,
          url: created.url,
        });
      } else {
        const mode = target === 'slides-cards' ? 'notecards' : 'notes';
        const plan = await requestGeminiSlidesPlan({
          title: cleanTitle,
          text: combinedText,
          images,
          pdf: aiAssets?.pdf,
          mode,
        });
        const created = await createGoogleSlidesProject({
          token,
          title: cleanTitle || plan.deckTitle,
          subtitle: plan.subtitle,
          slides: plan.slides,
          mode,
        });
        setCreatedResult({
          kind: 'Google Slides',
          title: created.title,
          url: created.url,
          slideCount: plan.slides.length + 1,
        });
      }
    } catch (err: unknown) {
      if (err instanceof GoogleAuthExpiredError) {
        onTokenExpired();
      }
      setError(
        err instanceof Error ? err.message : 'Failed creating Google Workspace project.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="google-export-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full max-w-[560px] rounded-2xl border border-[#2a2f3e] bg-[#161923] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="google-export-title"
              className="font-display text-lg font-semibold text-white"
            >
              Create new Google Docs or Google Slides project
            </h2>
            <p className="mt-1 text-xs text-[#9098ae]">
              Saves a brand-new project straight into your Google Drive using your current notes and materials.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#8f96ab] transition-colors hover:bg-[#222736] hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Format Selection Grid */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSelectTarget('doc-direct')}
            className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors ${
              target === 'doc-direct'
                ? 'border-[#6c5ce7] bg-[#6c5ce7]/15 text-white'
                : 'border-[#272c3a] bg-[#11141c] text-[#c8cddb] hover:border-[#394055]'
            }`}
          >
            <FileText className="h-4 w-4 text-[#8c7ef8]" />
            <div className="mt-2 text-sm font-semibold">New Google Doc</div>
            <div className="mt-0.5 text-xs text-[#8f96ab]">
              Copies your formatted document headings, lists & notes.
            </div>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleSelectTarget('doc-study')}
            className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors ${
              target === 'doc-study'
                ? 'border-[#6c5ce7] bg-[#6c5ce7]/15 text-white'
                : 'border-[#272c3a] bg-[#11141c] text-[#c8cddb] hover:border-[#394055]'
            }`}
          >
            <Sparkles className="h-4 w-4 text-[#8c7ef8]" />
            <div className="mt-2 text-sm font-semibold">Google Doc Study Guide</div>
            <div className="mt-0.5 text-xs text-[#8f96ab]">
              Gemini organizes everything into a structured study Doc.
            </div>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleSelectTarget('slides-notes')}
            className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors ${
              target === 'slides-notes'
                ? 'border-[#6c5ce7] bg-[#6c5ce7]/15 text-white'
                : 'border-[#272c3a] bg-[#11141c] text-[#c8cddb] hover:border-[#394055]'
            }`}
          >
            <Presentation className="h-4 w-4 text-[#f5b759]" />
            <div className="mt-2 text-sm font-semibold">Google Slides — Study Notes</div>
            <div className="mt-0.5 text-xs text-[#8f96ab]">
              Creates a visual slide deck with bullets & speaker notes.
            </div>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleSelectTarget('slides-cards')}
            className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors ${
              target === 'slides-cards'
                ? 'border-[#6c5ce7] bg-[#6c5ce7]/15 text-white'
                : 'border-[#272c3a] bg-[#11141c] text-[#c8cddb] hover:border-[#394055]'
            }`}
          >
            <Layers className="h-4 w-4 text-[#249d84]" />
            <div className="mt-2 text-sm font-semibold">Google Slides — Note Cards</div>
            <div className="mt-0.5 text-xs text-[#8f96ab]">
              Builds question/answer flashcard slides for active review.
            </div>
          </button>
        </div>

        {/* Project Name Input */}
        <div className="mt-4">
          <label
            htmlFor="google-project-title"
            className="block text-xs font-medium text-[#b5bac9]"
          >
            New Google {target.startsWith('slides') ? 'Slides' : 'Docs'} project title
          </label>
          <input
            id="google-project-title"
            type="text"
            value={projectTitle}
            onChange={(e) => setProjectTitle(e.target.value)}
            disabled={busy}
            placeholder="Enter project title"
            className="mt-1.5 w-full rounded-lg border border-[#2c3140] bg-[#11141c] px-3.5 py-2 text-sm text-white placeholder:text-[#6f768a] focus:border-[#6c5ce7] focus:outline-none"
          />
        </div>

        {/* Google Account Connection State */}
        <div className="mt-4 rounded-xl border border-[#262b38] bg-[#11141c] px-4 py-3">
          {googleToken ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-white">Connected to Google Workspace</div>
                <div className="truncate text-xs text-[#8f96ab]">
                  {googleUserEmail || 'Signed in with Google'}
                </div>
              </div>
              <span className="text-xs font-medium text-[#249d84]">Ready</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#9ca3b8]">
                Sign in with Google to create this project in your Drive.
              </p>
              <GoogleSignInButton
                onClick={async () => {
                  try {
                    await onGoogleSignIn();
                  } catch (err: unknown) {
                    setError(err instanceof Error ? err.message : 'Sign-in cancelled.');
                  }
                }}
              />
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-[#5a2b34] bg-[#2a181d] px-3.5 py-2.5 text-xs text-[#ff9aa8]"
          >
            {error}
          </div>
        )}

        {createdResult && (
          <div className="mt-4 rounded-xl border border-[#256b5b] bg-[#132924] p-4">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#34d399]" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white">
                  Created {createdResult.kind}: {createdResult.title}
                </div>
                <p className="mt-0.5 text-xs text-[#a7dcd0]">
                  {createdResult.slideCount
                    ? `${createdResult.slideCount} slides created in your Google Drive.`
                    : 'Document created and formatted in your Google Drive.'}
                </p>
                <a
                  href={createdResult.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-[#249d84] px-3.5 py-1.5 text-xs font-medium text-white no-underline transition-colors hover:bg-[#1e8570]"
                >
                  Open in {createdResult.kind}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2.5 border-t border-[#242834] pt-4">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-[#2c3140] bg-[#1e222d] px-4 py-2 text-xs font-medium text-[#d4d8e4] transition-colors hover:bg-[#272c3a] disabled:opacity-50"
          >
            Close
          </button>
          <button
            type="button"
            disabled={busy || !hasMaterial}
            onClick={handleCreateProject}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#5b4bd4] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {busy
              ? target.startsWith('slides')
                ? 'Creating Google Slides…'
                : 'Creating Google Doc…'
              : `Create ${target.startsWith('slides') ? 'Google Slides' : 'Google Doc'}`}
          </button>
        </div>
      </div>
    </div>
  );
};
