import type { PaperField } from '../types';

export function buildWorksheetPdf(
  paperImages: string[],
  paperFields: PaperField[] = []
): Blob {
  if (!paperImages.length) {
    throw new Error('Add a photo first.');
  }

  const enc = new TextEncoder();
  const objects: Array<string | Uint8Array[] | null> = [null];
  const add = (entry: string | Uint8Array[] = ''): number => {
    objects.push(entry);
    return objects.length - 1;
  };
  const ref = (id: number): string => `${id} 0 R`;
  const stream = (dict: string, bytes: Uint8Array): Uint8Array[] => [
    enc.encode(`<< ${dict} /Length ${bytes.length} >>\nstream\n`),
    bytes,
    enc.encode('\nendstream'),
  ];
  const num = (x: number): number => Number(x.toFixed(3));
  const pdfStr = (x: string): string =>
    `(${String(x)
      .replace(/[^\x20-\x7e]/g, '?')
      .replace(/[()\\]/g, '\\$&')})`;

  const catalog = add();
  const pages = add();
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const form = add();
  const kids: string[] = [];
  const fields: string[] = [];

  for (let i = 0; i < paperImages.length; i++) {
    const src = paperImages[i];
    const base64 = src.split(',')[1];
    if (!base64) {
      throw new Error('Invalid JPEG page');
    }
    const raw = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    let j = 2;
    let iw = 0;
    let ih = 0;

    while (j < raw.length) {
      if (raw[j++] !== 255) break;
      const marker = raw[j++];
      const len = raw[j] * 256 + raw[j + 1];
      if (marker === 192 || marker === 193 || marker === 194) {
        ih = raw[j + 3] * 256 + raw[j + 4];
        iw = raw[j + 5] * 256 + raw[j + 6];
        break;
      }
      j += len;
    }

    if (!iw || !ih) {
      throw new Error('Invalid JPEG page');
    }

    const w = 612;
    const h = num((w * ih) / iw);
    const page = add();
    const image = add(
      stream(
        `/Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
        raw
      )
    );
    const content = add(stream('', enc.encode(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`)));
    const annots: string[] = [];

    for (const [k, f] of paperFields.entries()) {
      if (f.page !== i) continue;
      const x = num(f.x * w);
      const y = num(h - (f.y + f.h) * h);
      const fw = num(f.w * w);
      const fh = num(f.h * h);
      const value = pdfStr(f.text || '');
      const fs = Math.min(12, Math.max(6, fh * 0.65));

      const ap = add(
        stream(
          `/Type /XObject /Subtype /Form /BBox [0 0 ${fw} ${fh}] /Resources << /Font << /Helv ${ref(font)} >> >>`,
          enc.encode(
            `q 0 0 ${fw} ${fh} re W n BT /Helv ${fs} Tf 0.05 0.15 0.55 rg 2 ${Math.max(1, fh - fs - 2)} Td ${value} Tj ET Q`
          )
        )
      );

      const field = add(
        `<< /Type /Annot /Subtype /Widget /FT /Tx /T ${pdfStr(`Page ${i + 1} answer ${k + 1}`)} /V ${value} /Rect [${[x, y, num(x + fw), num(y + fh)].join(' ')}] /P ${ref(page)} /F 4 /DA (/Helv ${fs} Tf 0.05 0.15 0.55 rg) /AP << /N ${ref(ap)} >> /BS << /W 0 >> >>`
      );
      annots.push(ref(field));
      fields.push(ref(field));
    }

    objects[page] =
      `<< /Type /Page /Parent ${ref(pages)} /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${ref(image)} >> >> /Contents ${ref(content)} /Annots [${annots.join(' ')}] >>`;
    kids.push(ref(page));
  }

  objects[catalog] = `<< /Type /Catalog /Pages ${ref(pages)} /AcroForm ${ref(form)} >>`;
  objects[pages] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`;
  objects[form] =
    `<< /Fields [${fields.join(' ')}] /DR << /Font << /Helv ${ref(font)} >> >> /DA (/Helv 11 Tf 0 g) /NeedAppearances true >>`;

  const chunks: Uint8Array[] = [];
  let offset = 0;
  const offsets: number[] = [0];

  const push = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
    chunks.push(bytes);
    offset += bytes.length;
  };

  push('%PDF-1.7\n');
  for (let i = 1; i < objects.length; i++) {
    offsets.push(offset);
    push(`${i} 0 obj\n`);
    const entry = objects[i];
    if (Array.isArray(entry)) {
      entry.forEach(push);
    } else if (entry !== null) {
      push(entry);
    }
    push('\nendobj\n');
  }

  const start = offset;
  push(`xref\n0 ${objects.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  push(`trailer\n<< /Size ${objects.length} /Root ${ref(catalog)} >>\nstartxref\n${start}\n%%EOF\n`);

  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}
