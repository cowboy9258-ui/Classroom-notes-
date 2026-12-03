import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '40mb' }));

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function extractReadableError(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Failed to generate study notes.';
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    // Not a JSON string
  }
  return raw;
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|try again/i.test(
    msg
  );
}

async function generateWithRetry(
  ai: GoogleGenAI,
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>,
  systemInstruction: string,
  extraConfig?: {
    responseMimeType?: string;
    responseSchema?: Record<string, unknown>;
  }
): Promise<string> {
  const attempts: Array<{ model: string; delayMs: number; lowThinking?: boolean }> = [
    { model: 'gemini-4-hydrogen', delayMs: 0, lowThinking: true },
    { model: 'gemini-4-hydrogen', delayMs: 1200, lowThinking: true },
    { model: 'gemini-3.1-flash-lite', delayMs: 600 },
    { model: 'gemini-4-hydrogen', delayMs: 1800 },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, attempt.delayMs));
    }
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: { parts },
        config: {
          systemInstruction,
          ...(extraConfig || {}),
          ...(attempt.lowThinking
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });
      const text = response.text?.trim();
      if (text) return text;
      lastError = new Error('No output was returned by Gemini.');
    } catch (err) {
      lastError = err;
      if (!isTransientError(err)) {
        throw err;
      }
    }
  }

  throw lastError ?? new Error('Gemini is temporarily unavailable. Please try again.');
}

function buildMultimodalParts(
  trimmedText: string,
  imageList: string[],
  pdf: string | undefined,
  promptText: string
): Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> {
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (typeof pdf === 'string' && pdf.startsWith('data:')) {
    const parsed = parseDataUrl(pdf);
    if (parsed) {
      parts.push({ inlineData: parsed });
    }
  }

  for (const img of imageList) {
    if (typeof img === 'string' && img.startsWith('data:')) {
      const parsed = parseDataUrl(img);
      if (parsed) {
        parts.push({ inlineData: parsed });
      }
    }
  }

  parts.push({
    text: trimmedText ? `${promptText}\n\nMATERIAL:\n${trimmedText}` : promptText,
  });

  return parts;
}

app.post('/api/study-notes', async (req, res) => {
  try {
    const { text = '', images = [], pdf, kind = 'source' } = req.body as {
      text?: string;
      images?: string[];
      pdf?: string;
      kind?: 'voice' | 'source' | 'scan' | 'document';
    };

    const trimmedText = typeof text === 'string' ? text.trim() : '';
    const imageList = Array.isArray(images) ? images.slice(0, 12) : [];

    if (!trimmedText && !pdf && imageList.length === 0) {
      res.status(400).json({ error: 'Import, scan, write, or record material first.' });
      return;
    }

    const ai = getAiClient();

    const promptIntro =
      kind === 'voice'
        ? 'Turn this lecture transcript into clear, thorough, student-friendly Gemini study notes.'
        : kind === 'scan'
          ? 'Analyze these scanned worksheet or lesson pages (and any extracted text) and create comprehensive Gemini study notes that explain key ideas, concepts, and practice questions.'
          : kind === 'document'
            ? 'Organize and expand these class notes into clear, well-structured Gemini study notes.'
            : 'Analyze this class material (including any embedded images, slides, or PDF pages) and create thorough, clear Gemini study notes.';

    const parts = buildMultimodalParts(trimmedText, imageList, pdf, promptIntro);

    const systemInstruction =
      'You are Gemini acting as an expert academic study tutor. Write thorough, easy-to-review study notes like Gemini would: clear explanations, highlighted key terms, structured takeaways, examples or diagram interpretations (when images/PDFs are provided), and self-check review questions. Output ONLY clean semantic HTML fragments suitable for inserting straight into a Google Docs-style rich editor (use <h2>, <h3>, <p>, <ul>, <ol>, <li>, <strong>, <em> — never wrap in ```html fences, never include <html>, <body>, <style>, or <script>, and never use raw markdown like ** or ###). Organize sections with <h2> headings such as Summary & Big Ideas, Key Concepts & Definitions, Detailed Notes, and Practice & Review Questions.';

    const rawNotes = await generateWithRetry(ai, parts, systemInstruction);
    const notes = rawNotes
      .replace(/^```html\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    res.json({ notes });
  } catch (err: unknown) {
    const message = extractReadableError(err);
    const status = message.includes('GEMINI_API_KEY')
      ? 400
      : isTransientError(err)
        ? 503
        : 500;
    res.status(status).json({ error: message });
  }
});

app.post('/api/google-slides-plan', async (req, res) => {
  try {
    const {
      title = '',
      text = '',
      images = [],
      pdf,
      mode = 'notes',
    } = req.body as {
      title?: string;
      text?: string;
      images?: string[];
      pdf?: string;
      mode?: 'notes' | 'notecards';
    };

    const trimmedText = typeof text === 'string' ? text.trim() : '';
    const imageList = Array.isArray(images) ? images.slice(0, 12) : [];

    if (!trimmedText && !pdf && imageList.length === 0) {
      res.status(400).json({ error: 'Write or import study material before creating Google Slides.' });
      return;
    }

    const ai = getAiClient();
    const isCards = mode === 'notecards';

    const promptText = isCards
      ? `Create a deck of 8 to 14 active-recall study note cards (flashcards) from this material${title ? ` titled "${title}"` : ''}.`
      : `Organize this material${title ? ` titled "${title}"` : ''} into 6 to 12 clear, visual presentation study slides with concise bullet points and detailed speaker notes.`;

    const parts = buildMultimodalParts(trimmedText, imageList, pdf, promptText);

    if (isCards) {
      const schema = {
        type: Type.OBJECT,
        properties: {
          deckTitle: { type: Type.STRING },
          subtitle: { type: Type.STRING },
          cards: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                prompt: { type: Type.STRING },
                hint: { type: Type.STRING },
                answer: { type: Type.STRING },
                memoryTip: { type: Type.STRING },
              },
              required: ['prompt', 'answer'],
            },
          },
        },
        required: ['deckTitle', 'subtitle', 'cards'],
      };

      const rawJson = await generateWithRetry(
        ai,
        parts,
        'You create crisp, high-yield study flashcards (note cards) for Google Slides. Each card needs a clear question or term prompt, an optional short hint, a direct accurate answer, and an optional quick memory tip.',
        {
          responseMimeType: 'application/json',
          responseSchema: schema,
        }
      );

      const parsed = JSON.parse(rawJson) as {
        deckTitle: string;
        subtitle: string;
        cards: Array<{ prompt: string; hint?: string; answer: string; memoryTip?: string }>;
      };

      const slides: Array<{ heading: string; bullets: string[]; speakerNotes?: string }> = [];
      (parsed.cards || []).forEach((card, idx) => {
        const num = idx + 1;
        const total = parsed.cards.length;
        slides.push({
          heading: `Card ${num}/${total} · Question`,
          bullets: [
            card.prompt,
            ...(card.hint?.trim() ? [`Hint: ${card.hint.trim()}`] : []),
          ],
          speakerNotes: `Answer: ${card.answer}`,
        });
        slides.push({
          heading: `Card ${num}/${total} · Answer`,
          bullets: [
            `Question: ${card.prompt}`,
            `Answer: ${card.answer}`,
            ...(card.memoryTip?.trim() ? [`Memory tip: ${card.memoryTip.trim()}`] : []),
          ],
          speakerNotes: card.memoryTip?.trim() || '',
        });
      });

      res.json({
        deckTitle: parsed.deckTitle || (title ? `${title} — Note Cards` : 'Study Note Cards'),
        subtitle: parsed.subtitle || `${parsed.cards?.length || 0} active-recall note cards`,
        slides,
      });
      return;
    }

    const notesSchema = {
      type: Type.OBJECT,
      properties: {
        deckTitle: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        slides: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              bullets: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              speakerNotes: { type: Type.STRING },
            },
            required: ['heading', 'bullets'],
          },
        },
      },
      required: ['deckTitle', 'subtitle', 'slides'],
    };

    const rawJson = await generateWithRetry(
      ai,
      parts,
      'You are designing clean, legible Google Slides study presentation decks. Keep each slide focused on one topic with 3 to 5 concise bullet points (10–16 words each) and thorough speaker notes explaining examples and details.',
      {
        responseMimeType: 'application/json',
        responseSchema: notesSchema,
      }
    );

    const parsed = JSON.parse(rawJson) as {
      deckTitle: string;
      subtitle: string;
      slides: Array<{ heading: string; bullets: string[]; speakerNotes?: string }>;
    };

    res.json({
      deckTitle: parsed.deckTitle || title || 'Study Notes Presentation',
      subtitle: parsed.subtitle || 'Structured study slides',
      slides: parsed.slides || [],
    });
  } catch (err: unknown) {
    const message = extractReadableError(err);
    const status = message.includes('GEMINI_API_KEY')
      ? 400
      : isTransientError(err)
        ? 503
        : 500;
    res.status(status).json({ error: message });
  }
});

app.post('/api/import-google', async (req, res) => {
  try {
    const { url } = req.body as { url?: string };
    if (!url || typeof url !== 'string') {
      res.status(400).json({ error: 'Provide a Google Docs, Slides, or Sheets URL.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(url.trim());
    } catch {
      res.status(400).json({ error: 'Invalid URL format.' });
      return;
    }

    if (parsed.hostname !== 'docs.google.com') {
      res.status(400).json({ error: 'Use a Google Docs, Slides or Sheets link.' });
      return;
    }

    const match = /^\/(document|presentation|spreadsheets)\/d\/([\w-]+)/.exec(parsed.pathname);
    if (!match) {
      res.status(400).json({ error: 'Invalid Google file link.' });
      return;
    }

    const [, docKind, docId] = match;
    const formatMap: Record<string, { ext: 'docx' | 'pptx' | 'xlsx'; exportUrl: string }> = {
      document: {
        ext: 'docx',
        exportUrl: `https://docs.google.com/document/d/${docId}/export?format=docx`,
      },
      presentation: {
        ext: 'pptx',
        exportUrl: `https://docs.google.com/presentation/d/${docId}/export/pptx`,
      },
      spreadsheets: {
        ext: 'xlsx',
        exportUrl: `https://docs.google.com/spreadsheets/d/${docId}/export?format=xlsx`,
      },
    };

    const target = formatMap[docKind];
    const upstream = await fetch(target.exportUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });

    const contentType = upstream.headers.get('content-type') || '';
    if (!upstream.ok || contentType.includes('text/html')) {
      res.status(403).json({
        error:
          'Google blocked direct access (file may be private). Click Open Google export, then upload the downloaded file below.',
      });
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Office-Kind', target.ext);
    res.send(buf);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to reach Google export.';
    res.status(502).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Class Notes server listening on http://localhost:${PORT}`);
  });
}

startServer();
