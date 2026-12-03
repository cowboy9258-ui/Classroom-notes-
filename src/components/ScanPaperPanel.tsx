import React, { useRef, useState } from 'react';
import { Camera, Download, FileCheck2, Sparkles, Trash2, Upload } from 'lucide-react';
import type { ClassItem } from '../types';
import { buildWorksheetPdf } from '../utils/pdf';
import {
  loadTesseract,
  recreatePaperText,
  renderPaperCanvas,
  withDeadline,
  type TesseractWorker,
} from '../utils/ocr';
import { requestGeminiStudyNotes } from '../utils/studyNotesApi';

interface ScanPaperPanelProps {
  classes: ClassItem[];
  activeClassId: string;
  onSaveWorksheet: (params: {
    classId: string;
    title: string;
    paperImages: string[];
    text: string;
    generatedStudyNotesHtml?: string;
    mode: 'full' | 'study';
  }) => void;
}

export const ScanPaperPanel: React.FC<ScanPaperPanelProps> = ({
  classes,
  activeClassId,
  onSaveWorksheet,
}) => {
  const [scannedPages, setScannedPages] = useState<string[]>([]);
  const [recognizedCount, setRecognizedCount] = useState(0);
  const [scanText, setScanText] = useState('');
  const [scanClassId, setScanClassId] = useState(activeClassId);
  const [scanTitle, setScanTitle] = useState('');
  const [scanMode, setScanMode] = useState<'full' | 'study'>('full');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const cameraRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);
  const ocrWorkerRef = useRef<TesseractWorker | null>(null);

  React.useEffect(() => {
    setScanClassId(activeClassId);
  }, [activeClassId]);

  const handleFiles = async (files: FileList | null) => {
    if (busy || !files || !files.length) return;
    setBusy(true);
    try {
      const nextPages: string[] = [];
      for (const f of Array.from(files)) {
        setStatus('Preparing full page…');
        const canvas = await renderPaperCanvas(f);
        nextPages.push(canvas.toDataURL('image/jpeg', 0.82));
      }
      setScannedPages((prev) => {
        const merged = [...prev, ...nextPages];
        setStatus(
          `${merged.length} full page(s) ready to save. No text recognition required.`
        );
        return merged;
      });
      if (!scanTitle) {
        setScanTitle(`Scanned paper – ${new Date().toLocaleDateString()}`);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to open photo.';
      setStatus(`Could not open photo: ${message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleExtractOcr = async () => {
    if (busy || !scannedPages.length) return;
    setBusy(true);
    let count = recognizedCount;
    try {
      setStatus('Starting text recognition (first use downloads language files)…');
      if (!ocrWorkerRef.current) {
        const lib = await withDeadline(
          loadTesseract(),
          30000,
          'Text recognition timed out. Your full paper is still ready to save.'
        );
        ocrWorkerRef.current = await withDeadline(
          lib.createWorker('eng', 0, {
            logger: (m) => {
              setStatus(
                m.status === 'recognizing text'
                  ? `Reading page ${count + 1} of ${scannedPages.length} — ${Math.round(
                      (m.progress || 0) * 100
                    )}%`
                  : `${m.status}…`
              );
            },
          }),
          90000,
          'Text recognition timed out. Your full paper is still ready to save.'
        );
      }

      while (count < scannedPages.length) {
        const blob = await (await fetch(scannedPages[count])).blob();
        const canvas = await renderPaperCanvas(blob, 1500);
        const result = await withDeadline(
          ocrWorkerRef.current.recognize(canvas, {}, { text: true, blocks: true }),
          90000,
          'Text recognition timed out. Your full paper is still ready to save.'
        );
        const recreated = recreatePaperText(result.data, canvas).trimEnd();
        setScanText(
          (prev) => `${prev ? `${prev}\n\n` : ''}Page ${count + 1}\n${recreated}`
        );
        count++;
        setRecognizedCount(count);
      }
      setStatus('Editable text ready. Full original pages are preserved.');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'OCR failed.';
      setStatus(message);
      if (ocrWorkerRef.current) {
        ocrWorkerRef.current.terminate().catch(() => {});
        ocrWorkerRef.current = null;
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClear = () => {
    if (busy) return;
    setScannedPages([]);
    setRecognizedCount(0);
    setScanText('');
    setStatus('Pages cleared.');
  };

  const handleDownloadPdfNow = () => {
    try {
      const blob = buildWorksheetPdf(scannedPages, []);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${scanTitle.trim() || 'worksheet'}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 120000);
      setStatus('PDF created and downloaded.');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Could not build PDF.';
      setStatus(`PDF export failed: ${message}`);
    }
  };

  const handleSave = async () => {
    if (busy) return;
    const t = scanText.trim();
    if (!t && !scannedPages.length) {
      setStatus('Scan a page or enter text first.');
      return;
    }

    let generatedStudyNotesHtml: string | undefined;
    if (scanMode === 'study') {
      setBusy(true);
      setStatus('Gemini is creating study notes from your paper…');
      try {
        generatedStudyNotesHtml = await requestGeminiStudyNotes({
          text: t,
          images: scannedPages,
          kind: 'scan',
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Gemini request failed.';
        setStatus(`Could not generate study notes: ${message}`);
        setBusy(false);
        return;
      }
      setBusy(false);
    }

    onSaveWorksheet({
      classId: scanClassId,
      title: scanTitle.trim() || 'Scanned paper',
      paperImages: scannedPages.slice(),
      text: t,
      generatedStudyNotesHtml,
      mode: scanMode,
    });
    setScannedPages([]);
    setRecognizedCount(0);
    setScanText('');
    setScanTitle('');
    setStatus('');
  };

  return (
    <section
      id="scanPanel"
      className="grid grid-cols-1 gap-6 rounded-xl border border-[#282c38] bg-[#191c24] p-5 sm:p-6 lg:grid-cols-2"
    >
      {/* Left: Capture & Pages */}
      <div>
        <h2 className="font-display text-lg font-semibold text-white">
          Worksheet scanner
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#8f96ab]">
          Capture photos of any paper or worksheet. Place fillable answer boxes once saved, or export straight to PDF.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => cameraRef.current?.click()}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#5b4bd4] disabled:opacity-50"
          >
            <Camera className="h-3.5 w-3.5" />
            Take photo
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => filesRef.current?.click()}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-[#212530] px-4 py-2 text-xs font-medium text-[#e9eaf0] transition-colors hover:bg-[#2a2f3d] disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload photos
          </button>
          <button
            type="button"
            disabled={busy || scannedPages.length === 0}
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-[#14161d] px-3 py-2 text-xs font-medium text-[#b5bac9] transition-colors hover:bg-[#212530] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>

        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={filesRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {status && (
          <div role="status" className="mt-3 text-xs text-[#b5bac9]">
            {status}
          </div>
        )}

        <div className="mt-4">
          {scannedPages.length === 0 ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-[#2c3140] bg-[#14161d] p-6 text-center">
              <p className="text-sm font-medium text-[#c8cddb]">No pages captured yet</p>
              <p className="mt-1 text-xs text-[#7c8399]">
                Take a photo or upload one or more worksheet pages to preview them here.
              </p>
            </div>
          ) : (
            <div className="max-h-[460px] space-y-4 overflow-y-auto pr-1">
              {scannedPages.map((src, idx) => (
                <div key={idx}>
                  <p className="mb-1.5 text-xs font-medium text-[#8f96ab] tabular-nums">
                    Page {idx + 1}
                  </p>
                  <img
                    src={src}
                    alt={`Full page ${idx + 1}`}
                    className="block w-full rounded-lg border border-[#282c38]"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Text & Save Options */}
      <div className="flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="scan-recreated-text"
              className="text-sm font-medium text-white"
            >
              Editable text (optional)
            </label>
            <button
              type="button"
              disabled={busy || recognizedCount >= scannedPages.length}
              onClick={handleExtractOcr}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-[#212530] px-3 py-1.5 text-xs font-medium text-[#e9eaf0] transition-colors hover:bg-[#2a2f3d] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Extract text (OCR)
            </button>
          </div>

          <textarea
            id="scan-recreated-text"
            value={scanText}
            onChange={(e) => setScanText(e.target.value)}
            placeholder="Your paper’s extracted text appears here…"
            className="font-mono mt-2 min-h-[190px] w-full resize-y overflow-auto rounded-lg border border-[#2c3140] bg-[#14161d] p-3 text-xs leading-relaxed whitespace-pre text-[#e9eaf0] placeholder:text-[#6f768a] focus:border-[#6c5ce7] focus:outline-none"
          />

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="scan-class"
                className="block text-xs font-medium text-[#b5bac9]"
              >
                Save to class
              </label>
              <select
                id="scan-class"
                value={scanClassId}
                onChange={(e) => setScanClassId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#2c3140] bg-[#14161d] px-3 py-2 text-sm text-[#e9eaf0] focus:border-[#6c5ce7] focus:outline-none"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="scan-title"
                className="block text-xs font-medium text-[#b5bac9]"
              >
                Note title
              </label>
              <input
                id="scan-title"
                type="text"
                value={scanTitle}
                onChange={(e) => setScanTitle(e.target.value)}
                placeholder="Worksheet or lesson name"
                className="mt-1.5 w-full rounded-lg border border-[#2c3140] bg-[#14161d] px-3 py-2 text-sm text-[#e9eaf0] placeholder:text-[#6f768a] focus:border-[#6c5ce7] focus:outline-none"
              />
            </div>
          </div>

          <label
            htmlFor="scan-mode"
            className="mt-3 block text-xs font-medium text-[#b5bac9]"
          >
            Note format
          </label>
          <select
            id="scan-mode"
            value={scanMode}
            onChange={(e) => setScanMode(e.target.value as 'full' | 'study')}
            className="mt-1.5 w-full rounded-lg border border-[#2c3140] bg-[#14161d] px-3 py-2 text-sm text-[#e9eaf0] focus:border-[#6c5ce7] focus:outline-none"
          >
            <option value="full">Full paper + editable text if available</option>
            <option value="study">Gemini study notes + original text</option>
          </select>
        </div>

        <div className="mt-5 flex flex-wrap gap-2.5 border-t border-[#242834] pt-4">
          <button
            type="button"
            disabled={busy}
            onClick={handleSave}
            className="inline-flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#5b4bd4] disabled:opacity-50"
          >
            <FileCheck2 className="h-4 w-4" />
            Create fillable worksheet
          </button>
          <button
            type="button"
            disabled={busy || scannedPages.length === 0}
            onClick={handleDownloadPdfNow}
            className="inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-[#212530] px-4 py-2.5 text-sm font-medium text-[#e9eaf0] transition-colors hover:bg-[#2a2f3d] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-4 w-4" />
            Download PDF
          </button>
        </div>
      </div>
    </section>
  );
};
