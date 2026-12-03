interface OcrWord {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

interface OcrLine {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  words?: OcrWord[];
}

interface OcrParagraph {
  lines?: OcrLine[];
}

interface OcrBlock {
  paragraphs?: OcrParagraph[];
}

export interface OcrResultData {
  text?: string;
  blocks?: OcrBlock[];
}

export interface TesseractWorker {
  recognize: (
    image: HTMLCanvasElement,
    options?: Record<string, unknown>,
    output?: { text?: boolean; blocks?: boolean }
  ) => Promise<{ data: OcrResultData }>;
  terminate: () => Promise<void>;
}

interface TesseractGlobal {
  createWorker: (
    langs: string,
    oem: number,
    options?: { logger?: (m: { status: string; progress?: number }) => void }
  ) => Promise<TesseractWorker>;
}

declare global {
  interface Window {
    Tesseract?: TesseractGlobal;
  }
}

let ocrScriptPromise: Promise<TesseractGlobal> | null = null;

export function loadTesseract(): Promise<TesseractGlobal> {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!ocrScriptPromise) {
    ocrScriptPromise = new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      tag.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract);
        else reject(new Error('Text recognition library failed to initialize.'));
      };
      tag.onerror = () => {
        ocrScriptPromise = null;
        reject(new Error('Could not load text recognition. Check your internet connection.'));
      };
      document.head.appendChild(tag);
    });
  }
  return ocrScriptPromise;
}

export function withDeadline<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

export async function renderPaperCanvas(file: Blob, max = 2200): Promise<HTMLCanvasElement> {
  let bitmap: ImageBitmap | HTMLImageElement;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Unsupported image. Try a JPEG or PNG photo.'));
      };
      img.src = url;
    });
  }

  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }
  if ('close' in bitmap && typeof bitmap.close === 'function') {
    bitmap.close();
  }
  return canvas;
}

export function recreatePaperText(data: OcrResultData, canvas: HTMLCanvasElement): string {
  const lines = (data.blocks || [])
    .flatMap((b) => (b.paragraphs || []).flatMap((p) => p.lines || []))
    .sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);

  if (!lines.length) return data.text || '';

  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return data.text || '';

  const pixels = ctx.getImageData(0, 0, w, h).data;
  const isDark = (x: number, y: number): boolean => {
    const i = (y * w + x) * 4;
    return pixels[i] + pixels[i + 1] + pixels[i + 2] < 390;
  };

  interface Rule {
    x: number;
    y: number;
    len: number;
  }

  const rules: Rule[] = [];
  const minRuleLen = Math.max(35, w * 0.055);
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x < w; x++) {
      if (isDark(x, y)) {
        run++;
      } else {
        if (run > minRuleLen) rules.push({ x: x - run, y, len: run });
        run = 0;
      }
    }
    if (run > minRuleLen) rules.push({ x: w - run, y, len: run });
  }

  const unique: Rule[] = [];
  for (const r of rules) {
    if (!unique.some((q) => Math.abs(q.y - r.y) < 5 && Math.abs(q.x - r.x) < 12)) {
      unique.push(r);
    }
  }

  const out: string[] = [];
  let prev = 0;

  for (const l of lines) {
    const b = l.bbox;
    const ht = b.y1 - b.y0;
    for (const r of unique.filter((ru) => ru.y > prev + 3 && ru.y < b.y0 - 3)) {
      out.push(
        ' '.repeat(Math.round((r.x / w) * 70)) +
          '_'.repeat(Math.max(5, Math.round((r.len / w) * 80)))
      );
    }
    if (prev && b.y0 - prev > ht * 1.4) out.push('');

    const words = l.words || [];
    let text = '';
    if (words.length) {
      let last = b.x0;
      for (const word of words) {
        const gap = word.bbox.x0 - last;
        const blank = unique.find(
          (ru) =>
            ru.y >= b.y0 &&
            ru.y <= b.y1 + 5 &&
            ru.x >= last - 3 &&
            ru.x + ru.len <= word.bbox.x0 + 5
        );
        if (blank) {
          text += ` ${'_'.repeat(Math.max(4, Math.round(blank.len / Math.max(5, ht * 0.45))))} `;
        } else if (text) {
          text += ' '.repeat(Math.max(1, Math.min(12, Math.round(gap / Math.max(5, ht * 0.5)))));
        }
        text += word.text;
        last = word.bbox.x1;
      }
      for (const r of unique.filter((ru) => ru.x > last && ru.y >= b.y0 && ru.y <= b.y1 + 5)) {
        text += ` ${'_'.repeat(Math.max(4, Math.round(r.len / Math.max(5, ht * 0.45))))}`;
      }
    } else {
      text = l.text.trim();
    }

    if (/^\d+[.)]\s/.test(text) && out.at(-1) !== '') out.push('');
    out.push(' '.repeat(Math.min(30, Math.round((b.x0 / w) * 70))) + text);
    prev = b.y1;
  }

  for (const r of unique.filter((ru) => ru.y > prev + 3)) {
    out.push(
      ' '.repeat(Math.round((r.x / w) * 70)) +
        '_'.repeat(Math.max(5, Math.round((r.len / w) * 80)))
    );
  }

  return out.join('\n').trimEnd();
}

export function formatStudyOutlineLocally(rawText: string): string {
  const t = rawText.replace(/\r/g, '').trim();
  if (!t) return '';

  const rows = t
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

  const isWorksheet = rows.some((x) =>
    /_{2,}|\bcomplete the sentences\b|\brewrite the sentences\b|\bfill in the blanks\b/i.test(x)
  );

  if (isWorksheet) {
    const prompts = rows
      .filter((x) =>
        /^\d+[.)]\s|\bcomplete the sentences\b|\brewrite the sentences\b|\bfill in the blanks\b/i.test(
          x
        )
      )
      .map((x) => `• ${x}`)
      .join('\n');
    return (
      `WORKSHEET STUDY GUIDE\n\n${prompts}\n\n` +
      `Practice — original questions and instructions\n${t}\n\n` +
      'Review: complete the exercises, then check your answers against your class materials.'
    );
  }

  const groups: Array<{ heading: string; lines: string[] }> = [
    { heading: 'Lesson content', lines: [] },
  ];
  let current = groups[0];

  for (const row of rows) {
    if (
      /^(?:slide\s+\d+|page\s+\d+|sheet\s*:|#{1,6}\s|\d+[.)]\s)/i.test(row) ||
      (row.length < 80 && /[A-Z]{3}/.test(row) && row === row.toUpperCase())
    ) {
      current = { heading: row, lines: [] };
      groups.push(current);
    } else {
      current.lines.push(row);
    }
  }

  const body = groups
    .filter((g) => g.lines.length || g.heading !== 'Lesson content')
    .map((g) => {
      const bullets = Array.from(
        new Set(g.lines.flatMap((x) => x.split(/(?<=[.!?])\s+(?=[A-Z])/)))
      )
        .map((x) => `• ${x.replace(/^[•–-]\s*/, '')}`)
        .join('\n');
      return `${g.heading}\n${bullets}`;
    })
    .join('\n\n');

  return `STUDY NOTES — from your source\n\n${body}`;
}
