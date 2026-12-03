import { fileToDataUrl, parseOfficeBuffer } from './office';
import { noteHtmlToPlainText } from './richText';

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
}

export type DriveTypeFilter = 'all' | 'docs' | 'slides' | 'sheets' | 'files';

export interface GoogleReadResult {
  title: string;
  text: string;
  images: string[];
  pdf?: string;
  summary: string;
}

export interface GoogleSlidesDeckSlide {
  heading: string;
  bullets: string[];
  speakerNotes?: string;
}

export class GoogleAuthExpiredError extends Error {
  constructor(message = 'Your Google sign-in session expired. Please sign in again.') {
    super(message);
    this.name = 'GoogleAuthExpiredError';
  }
}

export const MIME_GOOGLE_DOC = 'application/vnd.google-apps.document';
export const MIME_GOOGLE_SHEET = 'application/vnd.google-apps.spreadsheet';
export const MIME_GOOGLE_SLIDES = 'application/vnd.google-apps.presentation';
export const MIME_DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const MIME_PPTX =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const MIME_XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function googleFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new GoogleAuthExpiredError();
  }
  return res;
}

async function extractGoogleError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: { message?: string } };
    if (data?.error?.message) return data.error.message;
  } catch {
    // Ignore parse failures
  }
  return `${fallback} (HTTP ${res.status})`;
}

export function getDriveKindLabel(mimeType: string): string {
  if (mimeType === MIME_GOOGLE_DOC) return 'Google Doc';
  if (mimeType === MIME_GOOGLE_SLIDES) return 'Google Slides';
  if (mimeType === MIME_GOOGLE_SHEET) return 'Google Sheet';
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType === MIME_DOCX) return 'Word (.docx)';
  if (mimeType === MIME_PPTX) return 'PowerPoint (.pptx)';
  if (mimeType === MIME_XLSX) return 'Excel (.xlsx)';
  if (mimeType.startsWith('text/')) return 'Text';
  return 'File';
}

export async function listGoogleDriveFiles({
  token,
  query = '',
  filter = 'all',
}: {
  token: string;
  query?: string;
  filter?: DriveTypeFilter;
}): Promise<DriveFileItem[]> {
  const conditions: string[] = ['trashed = false'];

  if (filter === 'docs') {
    conditions.push(`mimeType = '${MIME_GOOGLE_DOC}'`);
  } else if (filter === 'slides') {
    conditions.push(`mimeType = '${MIME_GOOGLE_SLIDES}'`);
  } else if (filter === 'sheets') {
    conditions.push(`mimeType = '${MIME_GOOGLE_SHEET}'`);
  } else if (filter === 'files') {
    conditions.push(
      `(mimeType = 'application/pdf' or mimeType = '${MIME_DOCX}' or mimeType = '${MIME_PPTX}' or mimeType = '${MIME_XLSX}' or mimeType = 'text/plain' or mimeType = 'text/csv' or mimeType = 'text/markdown')`
    );
  } else {
    conditions.push(
      `(mimeType = '${MIME_GOOGLE_DOC}' or mimeType = '${MIME_GOOGLE_SLIDES}' or mimeType = '${MIME_GOOGLE_SHEET}' or mimeType = 'application/pdf' or mimeType = '${MIME_DOCX}' or mimeType = '${MIME_PPTX}' or mimeType = '${MIME_XLSX}' or mimeType = 'text/plain' or mimeType = 'text/csv')`
    );
  }

  const trimmedQ = query.trim().replace(/'/g, "\\'");
  if (trimmedQ) {
    conditions.push(`name contains '${trimmedQ}'`);
  }

  const params = new URLSearchParams({
    q: conditions.join(' and '),
    orderBy: 'modifiedTime desc',
    pageSize: '30',
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink,size)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await googleFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    token
  );
  if (!res.ok) {
    throw new Error(await extractGoogleError(res, 'Could not list Google Drive files'));
  }
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files || [];
}

export function extractGoogleFileIdFromUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl.trim());
    if (u.hostname === 'docs.google.com') {
      const match = u.pathname.match(/^\/(?:document|presentation|spreadsheets)\/d\/([\w-]+)/);
      return match?.[1] || null;
    }
    if (u.hostname === 'drive.google.com') {
      const pathMatch = u.pathname.match(/^\/file\/d\/([\w-]+)/);
      if (pathMatch?.[1]) return pathMatch[1];
      return u.searchParams.get('id');
    }
    return null;
  } catch {
    return null;
  }
}

/* ==================== READ GOOGLE DOCS COMPLETELY ==================== */
interface DocsParagraphElement {
  textRun?: { content?: string };
  inlineObjectElement?: unknown;
}
interface DocsStructuralElement {
  paragraph?: {
    paragraphStyle?: { namedStyleType?: string };
    bullet?: unknown;
    elements?: DocsParagraphElement[];
  };
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{ content?: DocsStructuralElement[] }>;
    }>;
  };
  tableOfContents?: { content?: DocsStructuralElement[] };
}

function readDocsElements(elements: DocsStructuralElement[] | undefined): string[] {
  if (!elements?.length) return [];
  const lines: string[] = [];

  for (const el of elements) {
    if (el.paragraph) {
      const rawText = (el.paragraph.elements || [])
        .map((pe) => pe.textRun?.content || '')
        .join('')
        .replace(/\n$/, '');
      const clean = rawText.trimEnd();
      if (clean) {
        const style = el.paragraph.paragraphStyle?.namedStyleType || '';
        if (style === 'HEADING_1' || style === 'TITLE') {
          lines.push(`# ${clean}`);
        } else if (style === 'HEADING_2' || style === 'SUBTITLE') {
          lines.push(`## ${clean}`);
        } else if (style.startsWith('HEADING_')) {
          lines.push(`### ${clean}`);
        } else if (el.paragraph.bullet) {
          lines.push(`• ${clean}`);
        } else {
          lines.push(clean);
        }
      }
    } else if (el.table) {
      for (const row of el.table.tableRows || []) {
        const cells = (row.tableCells || []).map((cell) =>
          readDocsElements(cell.content).join(' ')
        );
        if (cells.some(Boolean)) {
          lines.push(cells.join(' | '));
        }
      }
    } else if (el.tableOfContents) {
      lines.push(...readDocsElements(el.tableOfContents.content));
    }
  }
  return lines;
}

async function readFullGoogleDoc(fileId: string, token: string): Promise<GoogleReadResult> {
  let res = await googleFetch(
    `https://docs.googleapis.com/v1/documents/${fileId}?includeTabsContent=true`,
    token
  );
  if (!res.ok) {
    res = await googleFetch(`https://docs.googleapis.com/v1/documents/${fileId}`, token);
  }
  if (!res.ok) {
    throw new Error(await extractGoogleError(res, 'Could not read Google Doc'));
  }

  interface DocTab {
    tabProperties?: { title?: string };
    documentTab?: {
      body?: { content?: DocsStructuralElement[] };
      headers?: Record<string, { content?: DocsStructuralElement[] }>;
      footers?: Record<string, { content?: DocsStructuralElement[] }>;
      footnotes?: Record<string, { content?: DocsStructuralElement[] }>;
    };
    childTabs?: DocTab[];
  }

  const doc = (await res.json()) as {
    title?: string;
    body?: { content?: DocsStructuralElement[] };
    headers?: Record<string, { content?: DocsStructuralElement[] }>;
    footers?: Record<string, { content?: DocsStructuralElement[] }>;
    footnotes?: Record<string, { content?: DocsStructuralElement[] }>;
    tabs?: DocTab[];
  };

  const title = doc.title || 'Google Doc';
  const sections: string[] = [];
  let tabCount = 0;

  const collectTab = (tab: DocTab, depth = 0) => {
    tabCount++;
    const label = tab.tabProperties?.title || `Tab ${tabCount}`;
    const dt = tab.documentTab;
    if (dt) {
      const lines = readDocsElements(dt.body?.content);
      const footnoteLines = Object.values(dt.footnotes || {}).flatMap((f) =>
        readDocsElements(f.content)
      );
      const combined = [...lines, ...(footnoteLines.length ? ['Footnotes:', ...footnoteLines] : [])];
      if (combined.length) {
        const prefix = depth > 0 ? '  '.repeat(depth) : '';
        sections.push(`${prefix}=== ${label} ===\n${combined.join('\n')}`);
      }
    }
    for (const child of tab.childTabs || []) {
      collectTab(child, depth + 1);
    }
  };

  if (doc.tabs?.length) {
    for (const tab of doc.tabs) {
      collectTab(tab);
    }
  } else {
    const bodyLines = readDocsElements(doc.body?.content);
    const headerLines = Object.values(doc.headers || {}).flatMap((h) =>
      readDocsElements(h.content)
    );
    const footerLines = Object.values(doc.footers || {}).flatMap((f) =>
      readDocsElements(f.content)
    );
    const footnoteLines = Object.values(doc.footnotes || {}).flatMap((fn) =>
      readDocsElements(fn.content)
    );
    const all = [
      ...(headerLines.length ? [`Header: ${headerLines.join(' ')}`] : []),
      ...bodyLines,
      ...(footnoteLines.length ? ['Footnotes:', ...footnoteLines] : []),
      ...(footerLines.length ? [`Footer: ${footerLines.join(' ')}`] : []),
    ];
    if (all.length) sections.push(all.join('\n'));
  }

  const text = sections.join('\n\n').trim();
  return {
    title,
    text,
    images: [],
    summary: `Read entire Google Doc "${title}" (${tabCount > 1 ? `${tabCount} tabs, ` : ''}${text.length.toLocaleString()} characters).`,
  };
}

/* ==================== READ GOOGLE SHEETS COMPLETELY ==================== */
async function readFullGoogleSheet(fileId: string, token: string): Promise<GoogleReadResult> {
  const metaRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${fileId}?fields=properties.title,sheets.properties.title`,
    token
  );
  if (!metaRes.ok) {
    throw new Error(await extractGoogleError(metaRes, 'Could not read Google Sheet'));
  }

  const meta = (await metaRes.json()) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const title = meta.properties?.title || 'Google Sheet';
  const sheetNames = (meta.sheets || [])
    .map((s) => s.properties?.title)
    .filter((name): name is string => Boolean(name));

  if (!sheetNames.length) {
    return {
      title,
      text: '',
      images: [],
      summary: `Spreadsheet "${title}" has no sheets.`,
    };
  }

  const params = new URLSearchParams();
  for (const name of sheetNames) {
    const escaped = name.replace(/'/g, "''");
    params.append('ranges', `'${escaped}'`);
  }

  const valuesRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${fileId}/values:batchGet?${params.toString()}`,
    token
  );
  if (!valuesRes.ok) {
    throw new Error(await extractGoogleError(valuesRes, 'Could not read spreadsheet cells'));
  }

  const valuesData = (await valuesRes.json()) as {
    valueRanges?: Array<{ range?: string; values?: string[][] }>;
  };

  const parts: string[] = [];
  let totalRows = 0;

  (valuesData.valueRanges || []).forEach((vr, idx) => {
    const sheetTitle = sheetNames[idx] || vr.range || `Sheet ${idx + 1}`;
    const rows = (vr.values || []).filter((r) => r.some((cell) => String(cell).trim() !== ''));
    totalRows += rows.length;
    const formattedRows = rows.map((r) => r.join(' | '));
    parts.push(`Sheet: ${sheetTitle}\n${formattedRows.join('\n') || '(Empty sheet)'}`);
  });

  return {
    title,
    text: parts.join('\n\n').trim(),
    images: [],
    summary: `Read all ${sheetNames.length} sheet(s) and ${totalRows.toLocaleString()} row(s) from "${title}".`,
  };
}

/* ==================== READ GOOGLE SLIDES COMPLETELY ==================== */
interface SlidesPageElement {
  shape?: {
    text?: {
      textElements?: Array<{ textRun?: { content?: string } }>;
    };
  };
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        text?: {
          textElements?: Array<{ textRun?: { content?: string } }>;
        };
      }>;
    }>;
  };
  elementGroup?: {
    children?: SlidesPageElement[];
  };
}

function readSlidesElements(elements: SlidesPageElement[] | undefined): string[] {
  if (!elements?.length) return [];
  const out: string[] = [];

  for (const el of elements) {
    if (el.shape?.text?.textElements) {
      const txt = el.shape.text.textElements
        .map((t) => t.textRun?.content || '')
        .join('')
        .trim();
      if (txt) out.push(txt);
    }
    if (el.table) {
      for (const row of el.table.tableRows || []) {
        const rowTxt = (row.tableCells || [])
          .map((cell) =>
            (cell.text?.textElements || [])
              .map((t) => t.textRun?.content || '')
              .join('')
              .trim()
          )
          .filter(Boolean)
          .join(' | ');
        if (rowTxt) out.push(rowTxt);
      }
    }
    if (el.elementGroup?.children) {
      out.push(...readSlidesElements(el.elementGroup.children));
    }
  }
  return out;
}

async function readFullGoogleSlides(fileId: string, token: string): Promise<GoogleReadResult> {
  const res = await googleFetch(
    `https://slides.googleapis.com/v1/presentations/${fileId}`,
    token
  );
  if (!res.ok) {
    throw new Error(await extractGoogleError(res, 'Could not read Google Slides'));
  }

  const pres = (await res.json()) as {
    title?: string;
    slides?: Array<{
      pageElements?: SlidesPageElement[];
      slideProperties?: {
        notesPage?: {
          pageElements?: SlidesPageElement[];
        };
      };
    }>;
  };

  const title = pres.title || 'Google Slides';
  const slides = pres.slides || [];
  const blocks: string[] = [];

  slides.forEach((slide, idx) => {
    const contentLines = readSlidesElements(slide.pageElements);
    const notesLines = readSlidesElements(slide.slideProperties?.notesPage?.pageElements)
      .filter((line) => !/^\d+$/.test(line.trim()));

    const lines = [`Slide ${idx + 1}`, ...contentLines];
    if (notesLines.length) {
      lines.push(`Speaker notes: ${notesLines.join(' ')}`);
    }
    blocks.push(lines.join('\n'));
  });

  return {
    title,
    text: blocks.join('\n\n').trim(),
    images: [],
    summary: `Read all ${slides.length} slide(s) and speaker notes from "${title}".`,
  };
}

export async function readGoogleDriveFile({
  token,
  fileId,
  mimeType,
  fileName,
}: {
  token: string;
  fileId: string;
  mimeType?: string;
  fileName?: string;
}): Promise<GoogleReadResult> {
  let resolvedMime = mimeType;
  let resolvedName = fileName;

  if (!resolvedMime || !resolvedName) {
    const metaRes = await googleFetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name,mimeType&supportsAllDrives=true`,
      token
    );
    if (!metaRes.ok) {
      throw new Error(await extractGoogleError(metaRes, 'Could not access Drive file'));
    }
    const meta = (await metaRes.json()) as { name?: string; mimeType?: string };
    resolvedMime = resolvedMime || meta.mimeType || '';
    resolvedName = resolvedName || meta.name || 'Drive file';
  }

  if (resolvedMime === MIME_GOOGLE_DOC) {
    return readFullGoogleDoc(fileId, token);
  }
  if (resolvedMime === MIME_GOOGLE_SHEET) {
    return readFullGoogleSheet(fileId, token);
  }
  if (resolvedMime === MIME_GOOGLE_SLIDES) {
    return readFullGoogleSlides(fileId, token);
  }

  // Binary or text file stored in Google Drive
  const mediaRes = await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`,
    token
  );
  if (!mediaRes.ok) {
    throw new Error(await extractGoogleError(mediaRes, 'Could not download file from Drive'));
  }

  if (resolvedMime === 'application/pdf' || resolvedName.toLowerCase().endsWith('.pdf')) {
    const blob = await mediaRes.blob();
    if (blob.size > 15 * 1024 * 1024) {
      throw new Error('PDF exceeds 15 MB limit.');
    }
    const pdf = await fileToDataUrl(blob);
    return {
      title: resolvedName,
      text: `Google Drive PDF: ${resolvedName}`,
      images: [],
      pdf,
      summary: `Loaded PDF "${resolvedName}" from Google Drive for Gemini reading.`,
    };
  }

  if (
    resolvedMime === MIME_DOCX ||
    resolvedMime === MIME_PPTX ||
    resolvedMime === MIME_XLSX ||
    /\.(docx|pptx|xlsx)$/i.test(resolvedName)
  ) {
    const ext = resolvedMime === MIME_PPTX || /\.pptx$/i.test(resolvedName)
      ? 'pptx'
      : resolvedMime === MIME_XLSX || /\.xlsx$/i.test(resolvedName)
        ? 'xlsx'
        : 'docx';
    const parsed = await parseOfficeBuffer(await mediaRes.arrayBuffer(), ext);
    return {
      title: resolvedName,
      text: parsed.text,
      images: parsed.images,
      summary: `Read "${resolvedName}" from Google Drive (${parsed.text.length.toLocaleString()} chars${parsed.images.length ? `, ${parsed.images.length} images` : ''}).`,
    };
  }

  const text = await mediaRes.text();
  return {
    title: resolvedName,
    text,
    images: [],
    summary: `Read "${resolvedName}" from Google Drive (${text.length.toLocaleString()} characters).`,
  };
}

/* ==================== CREATE NEW GOOGLE DOC PROJECT ==================== */
interface DocBlock {
  kind: 'h1' | 'h2' | 'h3' | 'p' | 'ul' | 'ol' | 'quote' | 'hr';
  text: string;
}

function htmlToDocBlocks(rawHtmlOrText: string): DocBlock[] {
  const doc = new DOMParser().parseFromString(rawHtmlOrText, 'text/html');
  const blocks: DocBlock[] = [];

  const pushLines = (kind: DocBlock['kind'], text: string) => {
    const clean = text.replace(/\u00a0/g, ' ').replace(/\r/g, '').trim();
    if (clean) blocks.push({ kind, text: clean });
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      pushLines('p', node.textContent || '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    if (tag === 'H1') pushLines('h1', el.textContent || '');
    else if (tag === 'H2') pushLines('h2', el.textContent || '');
    else if (tag === 'H3' || tag === 'H4') pushLines('h3', el.textContent || '');
    else if (tag === 'BLOCKQUOTE') pushLines('quote', el.textContent || '');
    else if (tag === 'HR') blocks.push({ kind: 'hr', text: '────────────────────────' });
    else if (tag === 'UL') {
      el.querySelectorAll(':scope > li').forEach((li) => pushLines('ul', li.textContent || ''));
    } else if (tag === 'OL') {
      el.querySelectorAll(':scope > li').forEach((li) => pushLines('ol', li.textContent || ''));
    } else if (tag === 'TABLE') {
      el.querySelectorAll('tr').forEach((tr) => {
        const row = Array.from(tr.querySelectorAll('th, td'))
          .map((c) => (c.textContent || '').trim())
          .join(' | ');
        if (row) pushLines('p', row);
      });
    } else if (tag === 'P' || tag === 'DIV') {
      const hasBlockChildren = Array.from(el.children).some((c) =>
        ['H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'P', 'DIV', 'HR'].includes(
          c.tagName.toUpperCase()
        )
      );
      if (hasBlockChildren) {
        Array.from(el.childNodes).forEach(walk);
      } else {
        pushLines('p', el.innerText || el.textContent || '');
      }
    } else {
      Array.from(el.childNodes).forEach(walk);
    }
  };

  Array.from(doc.body.childNodes).forEach(walk);

  if (!blocks.length) {
    const plain = noteHtmlToPlainText(rawHtmlOrText);
    if (plain) pushLines('p', plain);
  }
  return blocks;
}

export async function createGoogleDocProject({
  token,
  title,
  htmlContent,
}: {
  token: string;
  title: string;
  htmlContent: string;
}): Promise<{ id: string; title: string; url: string }> {
  const cleanTitle = title.trim() || 'Class Notes Document';

  const createRes = await googleFetch('https://docs.googleapis.com/v1/documents', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: cleanTitle }),
  });

  if (!createRes.ok) {
    throw new Error(await extractGoogleError(createRes, 'Could not create Google Doc'));
  }

  const created = (await createRes.json()) as { documentId: string; title: string };
  const documentId = created.documentId;

  const blocks = htmlToDocBlocks(htmlContent);
  if (blocks.length > 0) {
    const requests: Array<Record<string, unknown>> = [];
    let cursor = 1; // Google Docs body always starts at index 1

    for (const block of blocks) {
      const lineText = `${block.text}\n`;
      const start = cursor;
      const end = cursor + lineText.length;

      requests.push({
        insertText: {
          location: { index: start },
          text: lineText,
        },
      });

      if (block.kind === 'h1' || block.kind === 'h2' || block.kind === 'h3') {
        requests.push({
          updateParagraphStyle: {
            range: { startIndex: start, endIndex: end },
            paragraphStyle: {
              namedStyleType:
                block.kind === 'h1'
                  ? 'HEADING_1'
                  : block.kind === 'h2'
                    ? 'HEADING_2'
                    : 'HEADING_3',
            },
            fields: 'namedStyleType',
          },
        });
      } else if (block.kind === 'ul') {
        requests.push({
          createParagraphBullets: {
            range: { startIndex: start, endIndex: end },
            bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE',
          },
        });
      } else if (block.kind === 'ol') {
        requests.push({
          createParagraphBullets: {
            range: { startIndex: start, endIndex: end },
            bulletPreset: 'NUMBERED_DECIMAL_ALPHA_ROMAN',
          },
        });
      } else if (block.kind === 'quote') {
        requests.push({
          updateParagraphStyle: {
            range: { startIndex: start, endIndex: end },
            paragraphStyle: {
              indentStart: { magnitude: 18, unit: 'PT' },
            },
            fields: 'indentStart',
          },
        });
        requests.push({
          updateTextStyle: {
            range: { startIndex: start, endIndex: end - 1 },
            textStyle: { italic: true },
            fields: 'italic',
          },
        });
      }

      cursor = end;
    }

    const batchRes = await googleFetch(
      `https://docs.googleapis.com/v1/documents/${documentId}:batchUpdate`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests }),
      }
    );

    if (!batchRes.ok) {
      throw new Error(await extractGoogleError(batchRes, 'Created Google Doc, but failed to write content'));
    }
  }

  return {
    id: documentId,
    title: created.title || cleanTitle,
    url: `https://docs.google.com/document/d/${documentId}/edit`,
  };
}

/* ==================== CREATE NEW GOOGLE SLIDES PROJECT ==================== */
export async function createGoogleSlidesProject({
  token,
  title,
  subtitle,
  slides,
  mode,
}: {
  token: string;
  title: string;
  subtitle: string;
  slides: GoogleSlidesDeckSlide[];
  mode: 'notes' | 'notecards';
}): Promise<{ id: string; title: string; url: string }> {
  const cleanTitle = title.trim() || 'Study Deck';

  const createRes = await googleFetch('https://slides.googleapis.com/v1/presentations', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: cleanTitle }),
  });

  if (!createRes.ok) {
    throw new Error(await extractGoogleError(createRes, 'Could not create Google Slides project'));
  }

  const created = (await createRes.json()) as {
    presentationId: string;
    title: string;
    slides?: Array<{
      objectId: string;
      pageElements?: Array<{
        objectId: string;
        shape?: { placeholder?: { type?: string } };
      }>;
    }>;
  };

  const presentationId = created.presentationId;
  const coverSlide = created.slides?.[0];
  const createRequests: Array<Record<string, unknown>> = [];

  if (coverSlide?.pageElements) {
    const titleEl = coverSlide.pageElements.find(
      (pe) =>
        pe.shape?.placeholder?.type === 'CENTERED_TITLE' ||
        pe.shape?.placeholder?.type === 'TITLE'
    );
    const subEl = coverSlide.pageElements.find(
      (pe) => pe.shape?.placeholder?.type === 'SUBTITLE'
    );
    if (titleEl) {
      createRequests.push({
        insertText: { objectId: titleEl.objectId, text: cleanTitle },
      });
    }
    if (subEl) {
      createRequests.push({
        insertText: { objectId: subEl.objectId, text: subtitle },
      });
    }
  }

  const suffix = Date.now().toString(36);
  const slideMappings = slides.map((s, idx) => ({
    slideId: `cn_slide_${suffix}_${idx}`,
    titleId: `cn_title_${suffix}_${idx}`,
    bodyId: `cn_body_${suffix}_${idx}`,
    data: s,
  }));

  slideMappings.forEach((m, idx) => {
    createRequests.push({
      createSlide: {
        objectId: m.slideId,
        insertionIndex: idx + 1,
        slideLayoutReference: { predefinedLayout: 'TITLE_AND_BODY' },
        placeholderIdMappings: [
          {
            layoutPlaceholder: { type: 'TITLE', index: 0 },
            objectId: m.titleId,
          },
          {
            layoutPlaceholder: { type: 'BODY', index: 0 },
            objectId: m.bodyId,
          },
        ],
      },
    });
  });

  if (createRequests.length > 0) {
    const createSlidesRes = await googleFetch(
      `https://slides.googleapis.com/v1/presentations/${presentationId}:batchUpdate`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: createRequests }),
      }
    );
    if (!createSlidesRes.ok) {
      throw new Error(
        await extractGoogleError(createSlidesRes, 'Created deck, but failed adding slides')
      );
    }
  }

  // Read back speaker notes shape IDs cleanly so we can populate speaker notes too
  const inspectRes = await googleFetch(
    `https://slides.googleapis.com/v1/presentations/${presentationId}?fields=slides(objectId,slideProperties.notesPage.notesProperties.speakerNotesObjectId)`,
    token
  );

  const speakerNotesBySlideId = new Map<string, string>();
  if (inspectRes.ok) {
    const inspected = (await inspectRes.json()) as {
      slides?: Array<{
        objectId: string;
        slideProperties?: {
          notesPage?: {
            notesProperties?: { speakerNotesObjectId?: string };
          };
        };
      }>;
    };
    for (const s of inspected.slides || []) {
      const notesObjId = s.slideProperties?.notesPage?.notesProperties?.speakerNotesObjectId;
      if (notesObjId) {
        speakerNotesBySlideId.set(s.objectId, notesObjId);
      }
    }
  }

  const textRequests: Array<Record<string, unknown>> = [];
  for (const m of slideMappings) {
    if (m.data.heading.trim()) {
      textRequests.push({
        insertText: {
          objectId: m.titleId,
          text: m.data.heading.trim(),
        },
      });
    }

    const bodyText = m.data.bullets.map((b) => b.trim()).filter(Boolean).join('\n');
    if (bodyText) {
      textRequests.push({
        insertText: {
          objectId: m.bodyId,
          text: bodyText,
        },
      });
      if (mode === 'notes') {
        textRequests.push({
          createParagraphBullets: {
            objectId: m.bodyId,
            textRange: { type: 'ALL' },
            bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE',
          },
        });
      }
    }

    const notesShapeId = speakerNotesBySlideId.get(m.slideId);
    if (notesShapeId && m.data.speakerNotes?.trim()) {
      textRequests.push({
        insertText: {
          objectId: notesShapeId,
          text: m.data.speakerNotes.trim(),
        },
      });
    }
  }

  if (textRequests.length > 0) {
    const populateRes = await googleFetch(
      `https://slides.googleapis.com/v1/presentations/${presentationId}:batchUpdate`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: textRequests }),
      }
    );
    if (!populateRes.ok) {
      throw new Error(
        await extractGoogleError(populateRes, 'Slides created, but failed populating slide text')
      );
    }
  }

  return {
    id: presentationId,
    title: created.title || cleanTitle,
    url: `https://docs.google.com/presentation/d/${presentationId}/edit`,
  };
}
