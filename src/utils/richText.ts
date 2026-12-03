const ALLOWED_TAGS = new Set([
  'P',
  'DIV',
  'BR',
  'H1',
  'H2',
  'H3',
  'H4',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'S',
  'STRIKE',
  'DEL',
  'SUP',
  'SUB',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
  'HR',
  'SPAN',
  'FONT',
  'A',
  'TABLE',
  'THEAD',
  'TBODY',
  'TR',
  'TH',
  'TD',
  'CODE',
  'PRE',
  'INPUT',
]);

const ALLOWED_STYLES = new Set([
  'color',
  'background-color',
  'text-align',
  'font-weight',
  'font-style',
  'text-decoration',
  'font-family',
  'font-size',
  'line-height',
  'margin-left',
  'padding-left',
]);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeInlineStyle(rawStyle: string): string {
  return rawStyle
    .split(';')
    .map((decl) => decl.trim())
    .filter(Boolean)
    .map((decl) => {
      const colonIdx = decl.indexOf(':');
      if (colonIdx < 0) return '';
      const prop = decl.slice(0, colonIdx).trim().toLowerCase();
      const val = decl.slice(colonIdx + 1).trim();
      if (!ALLOWED_STYLES.has(prop)) return '';
      if (/url\(|expression\(|javascript:/i.test(val)) return '';
      return `${prop}: ${val}`;
    })
    .filter(Boolean)
    .join('; ');
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sanitizeNoteHtml(rawHtml: string): string {
  if (!rawHtml.trim()) return '';
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');

  const cleanNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }

    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT') {
      return null;
    }

    if (tag === 'INPUT') {
      const type = (el.getAttribute('type') || '').toLowerCase();
      if (type !== 'checkbox') return null;
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'docs-checkbox';
      if (el.hasAttribute('checked') || (el as HTMLInputElement).checked) {
        checkbox.setAttribute('checked', 'checked');
      }
      return checkbox;
    }

    if (!ALLOWED_TAGS.has(tag)) {
      const frag = document.createDocumentFragment();
      for (const child of Array.from(el.childNodes)) {
        const cleaned = cleanNode(child);
        if (cleaned) frag.appendChild(cleaned);
      }
      return frag;
    }

    const nextEl = document.createElement(tag.toLowerCase());
    const styleAttr = el.getAttribute('style');
    if (styleAttr) {
      const safeStyle = sanitizeInlineStyle(styleAttr);
      if (safeStyle) nextEl.setAttribute('style', safeStyle);
    }

    if (tag === 'UL' && el.classList.contains('docs-checklist')) {
      nextEl.className = 'docs-checklist';
    }
    if (tag === 'BLOCKQUOTE' && el.classList.contains('docs-callout')) {
      nextEl.className = 'docs-callout';
    }

    if (tag === 'A') {
      const href = el.getAttribute('href') || '';
      if (isSafeHttpUrl(href)) {
        nextEl.setAttribute('href', href.trim());
        nextEl.setAttribute('target', '_blank');
        nextEl.setAttribute('rel', 'noopener noreferrer');
      }
    }

    if (tag === 'FONT') {
      const colorAttr = el.getAttribute('color');
      const faceAttr = el.getAttribute('face');
      const sizeAttr = el.getAttribute('size');
      if (colorAttr && !/url\(|javascript:/i.test(colorAttr)) {
        nextEl.setAttribute('color', colorAttr);
      }
      if (faceAttr && !/url\(|javascript:/i.test(faceAttr)) {
        nextEl.setAttribute('face', faceAttr);
      }
      if (sizeAttr && /^[1-7]$/.test(sizeAttr)) {
        nextEl.setAttribute('size', sizeAttr);
      }
    }

    for (const child of Array.from(el.childNodes)) {
      const cleaned = cleanNode(child);
      if (cleaned) nextEl.appendChild(cleaned);
    }
    return nextEl;
  };

  const container = document.createElement('div');
  for (const child of Array.from(doc.body.childNodes)) {
    const cleaned = cleanNode(child);
    if (cleaned) container.appendChild(cleaned);
  }
  return container.innerHTML;
}

export function isRichHtml(value: string): boolean {
  return /<(p|div|h[1-4]|ul|ol|li|br|strong|b|em|i|u|blockquote|span|table|a|pre|code|hr)\b/i.test(
    value
  );
}

export function plainTextToNoteHtml(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (isRichHtml(trimmed)) {
    return sanitizeNoteHtml(trimmed);
  }

  const lines = input.replace(/\r/g, '').split('\n');
  const htmlParts: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) {
      htmlParts.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      htmlParts.push('</ol>');
      inOl = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeLists();
      continue;
    }

    if (/^#{1,3}\s+/.test(line)) {
      closeLists();
      const level = line.startsWith('###') ? 'h3' : line.startsWith('##') ? 'h2' : 'h1';
      const content = line.replace(/^#{1,3}\s+/, '');
      htmlParts.push(`<${level}>${escapeHtml(content)}</${level}>`);
      continue;
    }

    if (/^[•\-*]\s+/.test(line)) {
      if (inOl) {
        htmlParts.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        htmlParts.push('<ul>');
        inUl = true;
      }
      htmlParts.push(`<li>${escapeHtml(line.replace(/^[•\-*]\s+/, ''))}</li>`);
      continue;
    }

    if (/^\d+[.)]\s+/.test(line)) {
      if (inUl) {
        htmlParts.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        htmlParts.push('<ol>');
        inOl = true;
      }
      htmlParts.push(`<li>${escapeHtml(line.replace(/^\d+[.)]\s+/, ''))}</li>`);
      continue;
    }

    closeLists();

    const looksLikeHeading =
      line.length <= 72 &&
      !/[.!?]$/.test(line) &&
      ((/[A-Z]{3}/.test(line) && line === line.toUpperCase()) ||
        /^(Summary|Big Ideas|Key Concepts|Key Takeaways|Detailed Notes|Review Questions|Practice|Lesson content|WORKSHEET STUDY GUIDE|STUDY NOTES)/i.test(
          line
        ));

    if (looksLikeHeading) {
      htmlParts.push(`<h3>${escapeHtml(line)}</h3>`);
    } else {
      htmlParts.push(`<p>${escapeHtml(rawLine)}</p>`);
    }
  }

  closeLists();
  return htmlParts.join('');
}

export function appendToNoteHtml(existing: string, addition: string): string {
  const additionHtml = plainTextToNoteHtml(addition);
  if (!additionHtml) return existing;
  const currentHtml = existing.trim() ? plainTextToNoteHtml(existing) : '';
  if (!currentHtml) return additionHtml;
  return `${currentHtml}<hr />${additionHtml}`;
}

export function noteHtmlToPlainText(value: string): string {
  if (!value.trim()) return '';
  if (!isRichHtml(value)) return value;

  const doc = new DOMParser().parseFromString(value, 'text/html');
  const lines: string[] = [];

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    if (tag === 'BR') return '\n';
    if (tag === 'HR') return '\n---\n';
    if (tag === 'INPUT' && (el as HTMLInputElement).type === 'checkbox') {
      return (el as HTMLInputElement).checked || el.hasAttribute('checked') ? '[x] ' : '[ ] ';
    }

    const childText: string = Array.from(el.childNodes).map(walk).join('');

    if (tag === 'TR') {
      const cells = Array.from(el.querySelectorAll('th, td'))
        .map((c) => (c.textContent || '').trim())
        .join(' | ');
      return `${cells}\n`;
    }

    if (tag === 'LI') {
      const parentTag = el.parentElement?.tagName.toUpperCase();
      if (parentTag === 'OL') {
        const index = Array.from(el.parentElement?.children || []).indexOf(el) + 1;
        return `${index}. ${childText.trim()}\n`;
      }
      return `• ${childText.trim()}\n`;
    }

    if (tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'H4') {
      return `\n${childText.trim()}\n`;
    }

    if (
      tag === 'P' ||
      tag === 'DIV' ||
      tag === 'BLOCKQUOTE' ||
      tag === 'UL' ||
      tag === 'OL' ||
      tag === 'TABLE'
    ) {
      return `${childText.trimEnd()}\n`;
    }

    return childText;
  };

  for (const child of Array.from(doc.body.childNodes)) {
    const chunk = walk(child);
    if (chunk) lines.push(chunk);
  }

  return lines.join('').replace(/\n{3,}/g, '\n\n').trim();
}

export function isNoteEmpty(value: string): boolean {
  return noteHtmlToPlainText(value).trim().length === 0;
}

export function getDocumentStats(value: string): {
  words: number;
  chars: number;
  readMinutes: number;
} {
  const plain = noteHtmlToPlainText(value).trim();
  if (!plain) return { words: 0, chars: 0, readMinutes: 0 };
  const words = plain.split(/\s+/).filter(Boolean).length;
  return {
    words,
    chars: plain.length,
    readMinutes: Math.max(1, Math.ceil(words / 200)),
  };
}

export interface OutlineHeading {
  index: number;
  level: 1 | 2 | 3;
  text: string;
}

export function extractOutlineHeadings(html: string): OutlineHeading[] {
  if (!html.trim()) return [];
  const doc = new DOMParser().parseFromString(plainTextToNoteHtml(html), 'text/html');
  const nodes = Array.from(doc.body.querySelectorAll('h1, h2, h3'));
  return nodes
    .map((el, index) => {
      const tag = el.tagName.toUpperCase();
      const level: 1 | 2 | 3 = tag === 'H1' ? 1 : tag === 'H2' ? 2 : 3;
      return {
        index,
        level,
        text: (el.textContent || '').trim(),
      };
    })
    .filter((h) => h.text.length > 0);
}
