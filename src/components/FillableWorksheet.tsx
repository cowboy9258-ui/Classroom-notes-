import React, { useEffect, useRef, useState } from 'react';
import { Download, Undo2 } from 'lucide-react';
import type { PaperField } from '../types';
import { buildWorksheetPdf } from '../utils/pdf';

interface FillableWorksheetProps {
  title: string;
  paperImages: string[];
  paperFields: PaperField[];
  onAddField: (field: PaperField) => void;
  onUpdateFieldText: (index: number, text: string) => void;
  onRemoveLastField: () => void;
}

interface DragState {
  page: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  rect: DOMRect;
}

export const FillableWorksheet: React.FC<FillableWorksheetProps> = ({
  title,
  paperImages,
  paperFields,
  onAddField,
  onUpdateFieldText,
  onRemoveLastField,
}) => {
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfStatus, setPdfStatus] = useState<string>(
    'Tap any blank line to add an answer box, or drag to set its size.'
  );
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const fieldRefs = useRef<Map<number, HTMLTextAreaElement>>(new Map());

  useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  useEffect(() => {
    if (focusIndex !== null) {
      fieldRefs.current.get(focusIndex)?.focus();
      setFocusIndex(null);
    }
  }, [focusIndex, paperFields.length]);

  if (!paperImages.length) return null;

  const handleDownloadPdf = () => {
    try {
      const blob = buildWorksheetPdf(paperImages, paperFields);
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      const url = URL.createObjectURL(blob);
      setPdfUrl(url);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${title || 'worksheet'}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setPdfStatus('PDF created. If the download did not start, use the link below:');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to create PDF.';
      setPdfUrl(null);
      setPdfStatus(`PDF export failed: ${message}`);
    }
  };

  return (
    <details
      id="savedPaper"
      open
      className="rounded-xl border border-[#282c38] bg-[#191c24] p-4 sm:p-5"
    >
      <summary className="cursor-pointer text-sm font-semibold text-white select-none">
        Fillable worksheet ({paperImages.length}{' '}
        {paperImages.length === 1 ? 'page' : 'pages'} · {paperFields.length} answer{' '}
        {paperFields.length === 1 ? 'box' : 'boxes'})
      </summary>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-[#242834] pb-3">
        <p className="text-xs text-[#8f96ab]">
          {pdfStatus}{' '}
          {pdfUrl && (
            <a
              href={pdfUrl}
              download={`${title || 'worksheet'}.pdf`}
              className="font-medium text-[#8db9ff] underline hover:text-white"
            >
              Open or download PDF
            </a>
          )}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={paperFields.length === 0}
            onClick={onRemoveLastField}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#2c3140] bg-[#212530] px-3 py-1.5 text-xs font-medium text-[#e9eaf0] transition-colors hover:bg-[#2a2f3d] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Remove last box
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#5b4bd4]"
          >
            <Download className="h-3.5 w-3.5" />
            Download fillable PDF
          </button>
        </div>
      </div>

      <div className="mt-4 space-y-5">
        {paperImages.map((src, pageIndex) => {
          const previewRect =
            dragState && dragState.page === pageIndex
              ? {
                  left:
                    Math.max(
                      0,
                      (Math.min(dragState.startX, dragState.currentX) - dragState.rect.left) /
                        dragState.rect.width
                    ) * 100,
                  top:
                    Math.max(
                      0,
                      (Math.min(dragState.startY, dragState.currentY) - dragState.rect.top) /
                        dragState.rect.height
                    ) * 100,
                  width:
                    (Math.abs(dragState.currentX - dragState.startX) / dragState.rect.width) * 100,
                  height:
                    (Math.abs(dragState.currentY - dragState.startY) / dragState.rect.height) * 100,
                }
              : null;

          return (
            <div
              key={pageIndex}
              className="relative mx-auto max-w-[780px] overflow-hidden rounded-lg border border-[#282c38]"
            >
              <img
                src={src}
                alt={`Worksheet page ${pageIndex + 1}`}
                draggable={false}
                className="block h-auto w-full touch-none select-none"
                onPointerDown={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDragState({
                    page: pageIndex,
                    startX: e.clientX,
                    startY: e.clientY,
                    currentX: e.clientX,
                    currentY: e.clientY,
                    rect,
                  });
                }}
                onPointerMove={(e) => {
                  if (!dragState || dragState.page !== pageIndex) return;
                  setDragState((prev) =>
                    prev ? { ...prev, currentX: e.clientX, currentY: e.clientY } : null
                  );
                }}
                onPointerCancel={() => setDragState(null)}
                onPointerUp={(e) => {
                  if (!dragState || dragState.page !== pageIndex) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  const x = Math.max(
                    0,
                    (Math.min(dragState.startX, e.clientX) - r.left) / r.width
                  );
                  const y = Math.max(
                    0,
                    (Math.min(dragState.startY, e.clientY) - r.top) / r.height
                  );
                  const dx = Math.abs(e.clientX - dragState.startX);
                  const dy = Math.abs(e.clientY - dragState.startY);
                  const w = Math.min(1 - x, dx > 10 ? dx / r.width : 0.22);
                  const h = Math.min(1 - y, dy > 10 ? dy / r.height : 0.045);
                  setDragState(null);
                  if (w < 0.01 || h < 0.01) return;

                  const nextIndex = paperFields.length;
                  setFocusIndex(nextIndex);
                  onAddField({ page: pageIndex, x, y, w, h, text: '' });
                }}
              />

              {previewRect && previewRect.width > 1 && previewRect.height > 1 && (
                <div
                  style={{
                    left: `${previewRect.left}%`,
                    top: `${previewRect.top}%`,
                    width: `${previewRect.width}%`,
                    height: `${previewRect.height}%`,
                  }}
                  className="pointer-events-none absolute border-2 border-dashed border-[#5997ef] bg-[#dcebff]/40"
                />
              )}

              {paperFields.map((f, globalIndex) => {
                if (f.page !== pageIndex) return null;
                return (
                  <textarea
                    key={globalIndex}
                    ref={(el) => {
                      if (el) fieldRefs.current.set(globalIndex, el);
                      else fieldRefs.current.delete(globalIndex);
                    }}
                    value={f.text || ''}
                    onChange={(e) => onUpdateFieldText(globalIndex, e.target.value)}
                    placeholder="Type here"
                    aria-label={`Worksheet answer ${globalIndex + 1}`}
                    style={{
                      left: `${f.x * 100}%`,
                      top: `${f.y * 100}%`,
                      width: `${f.w * 100}%`,
                      height: `${f.h * 100}%`,
                      fontSize: 'clamp(11px, 1.7vw, 16px)',
                      lineHeight: 1.15,
                    }}
                    className="absolute m-0 min-h-0 resize-none rounded-[2px] border border-[#5997ef] bg-[#dcebff]/75 px-1 py-0.5 text-[#123b9b] placeholder:text-[#123b9b]/60 focus:outline-none focus:ring-2 focus:ring-[#5997ef]"
                  />
                );
              })}
            </div>
          );
        })}
      </div>
    </details>
  );
};
