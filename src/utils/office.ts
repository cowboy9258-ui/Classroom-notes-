export interface OfficeParseResult {
  text: string;
  images: string[];
}

export function getGoogleExportUrl(rawUrl: string): {
  exportUrl: string;
  kind: 'docx' | 'pptx' | 'xlsx';
} {
  const u = new URL(rawUrl.trim());
  if (u.hostname !== 'docs.google.com') {
    throw new Error('Use a Google Docs, Slides or Sheets link.');
  }
  const match = u.pathname.match(/^\/(document|presentation|spreadsheets)\/d\/([\w-]+)/);
  if (!match) {
    throw new Error('Invalid Google file link.');
  }
  const [, docKind, id] = match;
  if (docKind === 'document') {
    return {
      kind: 'docx',
      exportUrl: `https://docs.google.com/document/d/${id}/export?format=docx`,
    };
  }
  if (docKind === 'presentation') {
    return {
      kind: 'pptx',
      exportUrl: `https://docs.google.com/presentation/d/${id}/export/pptx`,
    };
  }
  return {
    kind: 'xlsx',
    exportUrl: `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`,
  };
}

export function fileToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file.'));
    reader.readAsDataURL(blob);
  });
}

export async function resizeImageForAi(blob: Blob): Promise<string> {
  const img = await createImageBitmap(blob);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  img.close();
  return canvas.toDataURL('image/jpeg', 0.86);
}

interface ZipEntry {
  method: number;
  size: number;
  offset: number;
}

export async function parseOfficeBuffer(
  buffer: ArrayBuffer,
  kind: 'docx' | 'pptx' | 'xlsx'
): Promise<OfficeParseResult> {
  const v = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let end = -1;

  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) {
    throw new Error('Not a valid Office file');
  }

  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const entries = new Map<string, ZipEntry>();

  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) {
      throw new Error('Invalid ZIP directory');
    }
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true);
    const xl = v.getUint16(p + 30, true);
    const cl = v.getUint16(p + 32, true);
    const offset = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.slice(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    entries.set(name, { method, size, offset });
  }

  const tags = (node: Document | Element, tagName: string): Element[] =>
    Array.from(node.getElementsByTagNameNS('*', tagName));

  async function rawEntry(name: string): Promise<Uint8Array | null> {
    const e = entries.get(name);
    if (!e) return null;
    const o =
      e.offset +
      30 +
      v.getUint16(e.offset + 26, true) +
      v.getUint16(e.offset + 28, true);
    let raw = bytes.slice(o, o + e.size);
    if (e.method === 8) {
      const ds = new DecompressionStream('deflate-raw');
      const decompressed = await new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer();
      raw = new Uint8Array(decompressed);
    } else if (e.method !== 0) {
      throw new Error('Unsupported compression');
    }
    return raw;
  }

  async function xml(name: string): Promise<Document | null> {
    const raw = await rawEntry(name);
    if (!raw) return null;
    return new DOMParser().parseFromString(new TextDecoder().decode(raw), 'application/xml');
  }

  const out: string[] = [];
  const media: string[] = [];

  async function paragraphText(pEl: Element, name: string): Promise<string> {
    let text = tags(pEl, 't')
      .map((t) => t.textContent ?? '')
      .join('');
    const refs = tags(pEl, 'blip');
    if (!refs.length) return text;

    const dir = name.slice(0, name.lastIndexOf('/'));
    const base = name.split('/').pop() ?? '';
    const rel = await xml(`${dir}/_rels/${base}.rels`);

    for (const b of refs) {
      const embedId = b.getAttribute('r:embed');
      const r =
        rel &&
        tags(rel, 'Relationship').find((x) => x.getAttribute('Id') === embedId);
      if (!r || r.getAttribute('TargetMode') === 'External') continue;

      const targetAttr = r.getAttribute('Target') ?? '';
      const entryPath = new URL(targetAttr, `https://local.invalid/${dir}/`).pathname.slice(1);
      const ext = entryPath.split('.').pop()?.toLowerCase() ?? '';
      if (!['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
        text += ` [Unsupported embedded image: ${ext}]`;
        continue;
      }
      const raw = await rawEntry(entryPath);
      if (!raw) continue;
      const mimeType = `image/${ext === 'jpg' ? 'jpeg' : ext}`;
      const dataUrl = await resizeImageForAi(new Blob([raw as BlobPart], { type: mimeType }));
      media.push(dataUrl);
      text += ` [Embedded image ${media.length}]`;
    }
    return text;
  }

  if (kind === 'xlsx') {
    const book = await xml('xl/workbook.xml');
    const rels = await xml('xl/_rels/workbook.xml.rels');
    const shared = await xml('xl/sharedStrings.xml');
    if (!book || !rels) throw new Error('Workbook missing');

    const strings = shared
      ? tags(shared, 'si').map((x) =>
          tags(x, 't')
            .map((t) => t.textContent ?? '')
            .join('')
        )
      : [];

    const paths = new Map(
      tags(rels, 'Relationship').map((x) => [
        x.getAttribute('Id') ?? '',
        x.getAttribute('Target') ?? '',
      ])
    );

    for (const sh of tags(book, 'sheet')) {
      const rId = sh.getAttribute('r:id') ?? '';
      const targetPath = paths.get(rId);
      if (!targetPath) continue;
      const sheetPath = targetPath.startsWith('/') ? targetPath.slice(1) : `xl/${targetPath}`;
      const sheetDoc = await xml(sheetPath);
      if (!sheetDoc) continue;

      const rows = tags(sheetDoc, 'row').map((row) =>
        tags(row, 'c')
          .map((c) => {
            const t = c.getAttribute('t');
            let val = tags(c, 'v')[0]?.textContent ?? '';
            const formula = tags(c, 'f')[0]?.textContent;
            if (t === 's') val = strings[Number(val)] ?? val;
            if (t === 'inlineStr') {
              val = tags(c, 't')
                .map((a) => a.textContent ?? '')
                .join('');
            }
            if (t === 'b') val = val === '1' ? 'TRUE' : 'FALSE';
            return `${c.getAttribute('r') || ''}: ${val}${formula ? ` [=${formula}]` : ''}`;
          })
          .join(' | ')
      );
      out.push(`Sheet: ${sh.getAttribute('name') ?? 'Untitled'}\n${rows.join('\n')}`);
    }
  } else {
    const names = Array.from(entries.keys())
      .filter((n) =>
        kind === 'pptx'
          ? /^ppt\/slides\/slide\d+\.xml$/.test(n)
          : /^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(n)
      )
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    for (const name of names) {
      const doc = await xml(name);
      if (!doc) continue;
      const paras = (
        await Promise.all(tags(doc, 'p').map((pEl) => paragraphText(pEl, name)))
      ).filter(Boolean);

      const slideMatch = /slide(\d+)/.exec(name);
      const label =
        kind === 'pptx'
          ? `Slide ${slideMatch?.[1] ?? ''}`
          : name === 'word/document.xml'
            ? 'Document'
            : name.split('/').pop()?.replace('.xml', '') ?? 'Section';

      if (kind === 'pptx' && slideMatch) {
        for (const pic of tags(doc, 'pic')) {
          const picLabel = await paragraphText(pic, name);
          if (picLabel) paras.push(picLabel);
        }
        const notes = await xml(`ppt/notesSlides/notesSlide${slideMatch[1]}.xml`);
        if (notes) {
          const txt = tags(notes, 'p')
            .map((pEl) =>
              tags(pEl, 't')
                .map((t) => t.textContent ?? '')
                .join('')
            )
            .filter(Boolean);
          if (txt.length) {
            paras.push(`Speaker notes: ${txt.join(' ')}`);
          }
        }
      }

      out.push(`${label}\n${paras.join('\n')}`);
    }
  }

  return { text: out.join('\n\n'), images: media };
}
