import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderOpen,
  Link2,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import type { AiSourceAsset } from '../types';
import {
  fileToDataUrl,
  getGoogleExportUrl,
  parseOfficeBuffer,
} from '../utils/office';
import {
  extractGoogleFileIdFromUrl,
  getDriveKindLabel,
  GoogleAuthExpiredError,
  listGoogleDriveFiles,
  MIME_GOOGLE_DOC,
  MIME_GOOGLE_SHEET,
  MIME_GOOGLE_SLIDES,
  readGoogleDriveFile,
  type DriveFileItem,
  type DriveTypeFilter,
} from '../utils/googleWorkspace';
import { requestGeminiStudyNotes } from '../utils/studyNotesApi';
import { GoogleSignInButton } from './GoogleSignInButton';

interface MaterialImporterProps {
  noteId: string;
  source: string;
  aiAssets: AiSourceAsset | undefined;
  googleToken: string | null;
  googleUserEmail: string | null;
  onGoogleSignIn: () => Promise<string | null>;
  onTokenExpired: () => void;
  onSourceChange: (noteId: string, nextSource: string) => void;
  onSetAiAssets: (noteId: string, assets: AiSourceAsset | null) => void;
  onDeliverNotesToDoc: (params: {
    targetNoteId: string;
    content: string;
    createNewPage: boolean;
    newPageTitle?: string;
    sourceText?: string;
    assets?: AiSourceAsset | null;
  }) => void;
}

export const MaterialImporter: React.FC<MaterialImporterProps> = ({
  noteId,
  source,
  aiAssets,
  googleToken,
  googleUserEmail,
  onGoogleSignIn,
  onTokenExpired,
  onSourceChange,
  onSetAiAssets,
  onDeliverNotesToDoc,
}) => {
  const [googleUrl, setGoogleUrl] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveQuery, setDriveQuery] = useState('');
  const [driveFilter, setDriveFilter] = useState<DriveTypeFilter>('all');
  const [importedTitle, setImportedTitle] = useState('');
  const [destination, setDestination] = useState<'current' | 'new-page'>('current');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const exportLink = useMemo(() => {
    try {
      return getGoogleExportUrl(googleUrl).exportUrl;
    } catch {
      return null;
    }
  }, [googleUrl]);

  const fetchDriveList = useCallback(
    async (token: string, query: string, filter: DriveTypeFilter) => {
      setDriveLoading(true);
      try {
        const files = await listGoogleDriveFiles({ token, query, filter });
        setDriveFiles(files);
      } catch (err: unknown) {
        if (err instanceof GoogleAuthExpiredError) {
          onTokenExpired();
        }
        setStatus(err instanceof Error ? err.message : 'Unable to list Google Drive files.');
      } finally {
        setDriveLoading(false);
      }
    },
    [onTokenExpired]
  );

  useEffect(() => {
    if (googleToken) {
      fetchDriveList(googleToken, driveQuery, driveFilter);
    } else {
      setDriveFiles([]);
    }
  }, [googleToken, driveFilter, fetchDriveList]); // search runs on form submit or button click too

  const applyImportedResult = (
    targetNoteId: string,
    text: string,
    titleLabel: string,
    summaryMessage: string,
    assets: AiSourceAsset | null
  ) => {
    if (!text.trim() && !assets?.pdf && !(assets?.images && assets.images.length)) {
      throw new Error('No readable content found in this file.');
    }
    onSetAiAssets(targetNoteId, assets);
    onSourceChange(targetNoteId, text);
    if (titleLabel) setImportedTitle(titleLabel);
    setStatus(summaryMessage);
  };

  const handleReadDriveFile = async (file: DriveFileItem) => {
    if (!googleToken) return;
    const targetNoteId = noteId;
    setBusy(true);
    setStatus(`Reading all contents from "${file.name}"…`);
    try {
      const result = await readGoogleDriveFile({
        token: googleToken,
        fileId: file.id,
        mimeType: file.mimeType,
        fileName: file.name,
      });
      applyImportedResult(
        targetNoteId,
        result.text,
        result.title,
        result.summary,
        result.pdf || result.images.length
          ? { pdf: result.pdf, images: result.images, name: result.title }
          : null
      );
    } catch (err: unknown) {
      if (err instanceof GoogleAuthExpiredError) {
        onTokenExpired();
      }
      setStatus(err instanceof Error ? err.message : 'Could not read Google Drive file.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportGoogleLink = async () => {
    const targetNoteId = noteId;
    setBusy(true);
    try {
      const fileId = extractGoogleFileIdFromUrl(googleUrl);
      if (googleToken && fileId) {
        setStatus('Reading full Google file using your Google account…');
        const result = await readGoogleDriveFile({
          token: googleToken,
          fileId,
        });
        applyImportedResult(
          targetNoteId,
          result.text,
          result.title,
          result.summary,
          result.pdf || result.images.length
            ? { pdf: result.pdf, images: result.images, name: result.title }
            : null
        );
        return;
      }

      const { kind } = getGoogleExportUrl(googleUrl);
      setStatus('Reading whole public file…');

      const response = await fetch('/api/import-google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: googleUrl }),
      });

      if (!response.ok) {
        const errBody = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          errBody.error ||
            'Sign in with Google above to read private files directly, or click Google export and upload.'
        );
      }

      const officeKind =
        (response.headers.get('X-Office-Kind') as 'docx' | 'pptx' | 'xlsx' | null) ||
        kind;
      const buffer = await response.arrayBuffer();
      const parsed = await parseOfficeBuffer(buffer, officeKind);
      applyImportedResult(
        targetNoteId,
        parsed.text,
        'Imported Google file',
        `Imported ${parsed.text.length.toLocaleString()} characters. Ready to generate study notes.`,
        parsed.images.length ? { images: parsed.images } : null
      );
    } catch (err: unknown) {
      if (err instanceof GoogleAuthExpiredError) {
        onTokenExpired();
      }
      setStatus(
        err instanceof Error
          ? err.message
          : 'Could not access that Google link. Sign in with Google above or upload an exported file.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    const targetNoteId = noteId;
    setBusy(true);
    try {
      setStatus(`Reading ${file.name}…`);
      const kind = file.name.split('.').pop()?.toLowerCase() ?? '';
      const baseName = file.name.replace(/\.[^.]+$/, '');

      if (kind === 'pdf') {
        if (file.size > 15 * 1024 * 1024) {
          throw new Error('PDF exceeds 15 MB');
        }
        const pdfDataUrl = await fileToDataUrl(file);
        applyImportedResult(
          targetNoteId,
          `PDF: ${file.name}`,
          baseName,
          `Loaded PDF "${file.name}". Click Generate study notes to read every page with Gemini.`,
          { pdf: pdfDataUrl, name: file.name }
        );
      } else if (kind === 'docx' || kind === 'pptx' || kind === 'xlsx') {
        const parsed = await parseOfficeBuffer(await file.arrayBuffer(), kind);
        applyImportedResult(
          targetNoteId,
          parsed.text,
          baseName,
          `Read "${file.name}" (${parsed.text.length.toLocaleString()} characters${
            parsed.images.length ? `, ${parsed.images.length} images` : ''
          }).`,
          parsed.images.length ? { images: parsed.images, name: baseName } : null
        );
      } else {
        const text = await file.text();
        applyImportedResult(
          targetNoteId,
          text,
          baseName,
          `Imported "${file.name}" (${text.length.toLocaleString()} characters).`,
          null
        );
      }
    } catch (err: unknown) {
      setStatus(`Import failed: ${err instanceof Error ? err.message : 'Unable to read file.'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateAiNotes = async () => {
    const targetNoteId = noteId;
    const assets = aiAssets || {};
    if (!source.trim() && !assets.pdf && !(assets.images && assets.images.length)) {
      setStatus('Select a Google Drive file, paste a link, or upload a file first.');
      return;
    }

    setAiBusy(true);
    setStatus('Gemini is reading everything in your material and writing study notes…');
    try {
      const notes = await requestGeminiStudyNotes({
        text: source,
        images: assets.images || [],
        pdf: assets.pdf,
        kind: 'source',
      });
      onDeliverNotesToDoc({
        targetNoteId,
        content: notes,
        createNewPage: destination === 'new-page',
        newPageTitle: importedTitle || 'Imported Study Notes',
        sourceText: source,
        assets: aiAssets || null,
      });
      setStatus('Gemini study notes created on the Document page.');
    } catch (err: unknown) {
      setStatus(
        `Gemini generation failed: ${err instanceof Error ? err.message : 'Request failed.'}`
      );
    } finally {
      setAiBusy(false);
    }
  };

  const handleAddOriginalToDoc = () => {
    if (!source.trim()) return;
    onDeliverNotesToDoc({
      targetNoteId: noteId,
      content: source,
      createNewPage: destination === 'new-page',
      newPageTitle: importedTitle || 'Imported Material',
      sourceText: source,
      assets: aiAssets || null,
    });
  };

  const renderDriveIcon = (mimeType: string) => {
    if (mimeType === MIME_GOOGLE_SLIDES) {
      return <Presentation className="h-4 w-4 shrink-0 text-[#f5b759]" />;
    }
    if (mimeType === MIME_GOOGLE_SHEET) {
      return <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#34d399]" />;
    }
    if (mimeType === MIME_GOOGLE_DOC) {
      return <FileText className="h-4 w-4 shrink-0 text-[#60a5fa]" />;
    }
    return <FolderOpen className="h-4 w-4 shrink-0 text-[#9ca3b8]" />;
  };

  return (
    <div className="grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-[1.08fr_1fr]">
      {/* Left Column: Google Drive Browser + Links + Local Upload */}
      <div className="flex flex-col gap-5">
        {/* Google Drive Browser Card */}
        <section className="rounded-xl border border-[#252a38] bg-[#13161f] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Google Drive library
              </h2>
              <p className="mt-0.5 text-xs text-[#8f96ab]">
                Reads entire Google Docs (all tabs), Google Sheets (all sheets), Google Slides (+ speaker notes), and PDFs.
              </p>
            </div>
            {googleToken && (
              <button
                type="button"
                disabled={driveLoading}
                onClick={() => fetchDriveList(googleToken, driveQuery, driveFilter)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c3140] bg-[#1b1f2c] px-2.5 py-1.5 text-xs font-medium text-[#d4d8e4] transition-colors hover:bg-[#252a3a] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${driveLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
          </div>

          {!googleToken ? (
            <div className="mt-4 flex flex-col items-start gap-3 rounded-xl border border-dashed border-[#2e3447] bg-[#171b26] p-4">
              <p className="text-xs leading-relaxed text-[#b5bac9]">
                Sign in with Google to browse your Drive and let Gemini read everything inside your Docs, Sheets, and Slides.
              </p>
              <GoogleSignInButton
                onClick={async () => {
                  try {
                    await onGoogleSignIn();
                  } catch (err: unknown) {
                    setStatus(err instanceof Error ? err.message : 'Google sign-in cancelled.');
                  }
                }}
              />
            </div>
          ) : (
            <div className="mt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8f96ab]">
                <span className="truncate">Signed in as {googleUserEmail || 'Google user'}</span>
              </div>

              {/* Search & Type Filter */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  fetchDriveList(googleToken, driveQuery, driveFilter);
                }}
                className="mt-2.5 flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#7c8399]" />
                  <input
                    type="search"
                    value={driveQuery}
                    onChange={(e) => setDriveQuery(e.target.value)}
                    placeholder="Search Google Drive by title…"
                    aria-label="Search Google Drive files"
                    className="w-full rounded-lg border border-[#2c3140] bg-[#181c27] py-1.5 pr-3 pl-8 text-xs text-white placeholder:text-[#6f768a] focus:border-[#6c5ce7] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={driveLoading}
                  className="rounded-lg border border-[#2c3140] bg-[#212636] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#2b3145]"
                >
                  Search
                </button>
              </form>

              <div className="mt-2.5 flex flex-wrap gap-1 rounded-lg bg-[#181c27] p-1">
                {(
                  [
                    ['all', 'All'],
                    ['docs', 'Docs'],
                    ['slides', 'Slides'],
                    ['sheets', 'Sheets'],
                    ['files', 'PDF & Files'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDriveFilter(key)}
                    className={`flex-1 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                      driveFilter === key
                        ? 'bg-[#6c5ce7] text-white'
                        : 'text-[#8f96ab] hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="mt-3 max-h-[260px] divide-y divide-[#222634] overflow-y-auto rounded-lg border border-[#242836] bg-[#171b26]">
                {driveLoading ? (
                  <p className="p-4 text-center text-xs text-[#8f96ab]">
                    Loading your Google Drive files…
                  </p>
                ) : driveFiles.length === 0 ? (
                  <p className="p-4 text-center text-xs text-[#8f96ab]">
                    No matching Drive files found.
                  </p>
                ) : (
                  driveFiles.map((file) => (
                    <div
                      key={file.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-[#1e2331]"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {renderDriveIcon(file.mimeType)}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-white">
                            {file.name}
                          </div>
                          <div className="text-[11px] text-[#7c8399] tabular-nums">
                            {getDriveKindLabel(file.mimeType)}
                            {file.modifiedTime
                              ? ` · ${new Date(file.modifiedTime).toLocaleDateString()}`
                              : ''}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleReadDriveFile(file)}
                        className="shrink-0 whitespace-nowrap rounded-md border border-[#343a4e] bg-[#232838] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:border-[#6c5ce7] hover:bg-[#6c5ce7] disabled:opacity-45"
                      >
                        Read file
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </section>

        {/* Link or Local File Card */}
        <section className="rounded-xl border border-[#252a38] bg-[#13161f] p-4">
          <h3 className="text-sm font-semibold text-white">Paste Google link or upload file</h3>
          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              value={googleUrl}
              onChange={(e) => setGoogleUrl(e.target.value)}
              placeholder="https://docs.google.com/… or drive.google.com/…"
              aria-label="Google file URL"
              className="min-w-0 flex-1 rounded-lg border border-[#2c3140] bg-[#181c27] px-3 py-2 text-xs text-white placeholder:text-[#6f768a] focus:border-[#6c5ce7] focus:outline-none"
            />
            <button
              type="button"
              disabled={busy || !googleUrl.trim()}
              onClick={handleImportGoogleLink}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2c3140] bg-[#212636] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[#2a3044] disabled:opacity-45"
            >
              <Link2 className="h-3.5 w-3.5" />
              Import link
            </button>
            {exportLink && (
              <a
                href={exportLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2c3140] bg-[#181c27] px-3 py-2 text-xs font-medium text-[#c8cddb] no-underline transition-colors hover:bg-[#212636]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Export
              </a>
            )}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="mt-2.5 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#343a4c] bg-[#181c27] px-3 py-2.5 text-xs font-medium text-[#c8cddb] transition-colors hover:border-[#6c5ce7] hover:text-white disabled:opacity-50"
          >
            <FileUp className="h-3.5 w-3.5" />
            Upload local .docx, .pptx, .xlsx, .pdf, .txt
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".docx,.pptx,.xlsx,.txt,.md,.csv,.tsv,.pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileUpload(file);
              e.target.value = '';
            }}
          />
        </section>
      </div>

      {/* Right Column: Full Extracted Text + Destination + Generate Gemini Study Notes */}
      <section className="flex flex-col justify-between rounded-xl border border-[#252a38] bg-[#13161f] p-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-white">
              Extracted source &amp; study notes
            </h2>
            {source.trim() && (
              <span className="text-xs text-[#8f96ab] tabular-nums">
                {source.length.toLocaleString()} chars
              </span>
            )}
          </div>

          {status && (
            <div
              role="status"
              className="mt-2.5 rounded-lg border border-[#282e3f] bg-[#181c27] px-3 py-2 text-xs leading-relaxed text-[#cfd4e3]"
            >
              {status}
            </div>
          )}

          <textarea
            value={source}
            onChange={(e) => onSourceChange(noteId, e.target.value)}
            placeholder="All slides, spreadsheet tabs, document text, or pasted class material appears here. Nothing clutters your Document page until you add it or generate study notes."
            aria-label="Imported source material"
            className="mt-3 min-h-[290px] w-full resize-y rounded-lg border border-[#2c3140] bg-[#181c27] p-3 text-xs leading-relaxed text-[#e9eaf0] placeholder:text-[#6f768a] focus:border-[#6c5ce7] focus:outline-none"
          />
        </div>

        <div className="mt-4 space-y-3 border-t border-[#242834] pt-4">
          <div>
            <span className="block text-xs font-medium text-[#b5bac9]">
              Where should generated notes go?
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-lg bg-[#181c27] p-1">
              <button
                type="button"
                onClick={() => setDestination('current')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  destination === 'current'
                    ? 'bg-[#2a3042] text-white'
                    : 'text-[#8f96ab] hover:text-white'
                }`}
              >
                Current Document page
              </button>
              <button
                type="button"
                onClick={() => setDestination('new-page')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  destination === 'new-page'
                    ? 'bg-[#2a3042] text-white'
                    : 'text-[#8f96ab] hover:text-white'
                }`}
              >
                Create new Note page
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={aiBusy || busy}
              onClick={handleGenerateAiNotes}
              className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#5b4bd4] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {aiBusy ? 'Generating Gemini notes…' : 'Generate Gemini study notes'}
            </button>
            <button
              type="button"
              disabled={!source.trim()}
              onClick={handleAddOriginalToDoc}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2c3140] bg-[#212636] px-3.5 py-2.5 text-xs font-medium text-[#e9eaf0] transition-colors hover:bg-[#2a3044] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              Add raw text
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
