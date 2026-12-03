import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Calendar,
  CheckSquare,
  ChevronDown,
  Eraser,
  Highlighter,
  Indent,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Outdent,
  Palette,
  PanelLeft,
  Printer,
  Quote,
  Redo2,
  Search,
  Sparkles,
  Strikethrough,
  Subscript,
  Superscript,
  Table2,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import {
  extractOutlineHeadings,
  getDocumentStats,
  isNoteEmpty,
  plainTextToNoteHtml,
  sanitizeNoteHtml,
} from '../utils/richText';
import type { GoogleExportTarget } from './GoogleExportModal';

interface DocsEditorProps {
  noteId: string;
  title: string;
  content: string;
  paperLight: boolean;
  onTitleChange: (title: string) => void;
  onContentChange: (htmlContent: string) => void;
  onTogglePaperLight: () => void;
  onCreateNewNote: () => void;
  onExportTxt: () => void;
  onGenerateStudyNotes: () => void;
  onOpenGoogleExport: (target: GoogleExportTarget) => void;
}

type BlockFormat = 'P' | 'H1' | 'H2' | 'H3' | 'BLOCKQUOTE';
type MenuName = 'file' | 'edit' | 'insert' | 'format' | 'view' | 'google' | null;

const FONT_FAMILIES = [
  { label: 'Jakarta Sans', value: '"Plus Jakarta Sans", system-ui, sans-serif' },
  { label: 'Bricolage', value: '"Bricolage Grotesque", system-ui, sans-serif' },
  { label: 'Serif (Georgia)', value: 'Georgia, Cambria, "Times New Roman", serif' },
  { label: 'Mono', value: '"JetBrains Mono", ui-monospace, monospace' },
];

export const DocsEditor: React.FC<DocsEditorProps> = ({
  noteId,
  title,
  content,
  paperLight,
  onTitleChange,
  onContentChange,
  onTogglePaperLight,
  onCreateNewNote,
  onExportTxt,
  onGenerateStudyNotes,
  onOpenGoogleExport,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const lastSyncedRef = useRef<string>('');
  const lastNoteIdRef = useRef<string>('');
  const savedRangeRef = useRef<Range | null>(null);

  const [openMenu, setOpenMenu] = useState<MenuName>(null);
  const [showOutline, setShowOutline] = useState(true);
  const [pageless, setPageless] = useState(false);
  const [zoom, setZoom] = useState<'90' | '100' | '115' | '125'>('100');
  const [lineSpacing, setLineSpacing] = useState<'1.45' | '1.7' | '2'>('1.7');
  const [fontSize, setFontSize] = useState('15px');
  const [fontFamily, setFontFamily] = useState(FONT_FAMILIES[0].value);
  const [blockFormat, setBlockFormat] = useState<BlockFormat>('P');

  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [findFeedback, setFindFeedback] = useState('');

  const [linkBarOpen, setLinkBarOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');

  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    ul: false,
    ol: false,
  });

  const normalizedHtml = useMemo(() => plainTextToNoteHtml(content), [content]);
  const empty = useMemo(() => isNoteEmpty(content), [content]);
  const stats = useMemo(() => getDocumentStats(content), [content]);
  const outlineHeadings = useMemo(() => extractOutlineHeadings(content), [content]);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    const noteSwitched = lastNoteIdRef.current !== noteId;
    const externalChange = normalizedHtml !== lastSyncedRef.current;

    if (noteSwitched || (externalChange && el.innerHTML !== normalizedHtml)) {
      el.innerHTML = normalizedHtml;
      lastSyncedRef.current = normalizedHtml;
      lastNoteIdRef.current = noteId;
    }
  }, [noteId, normalizedHtml]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const captureSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (savedRangeRef.current && sel) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const refreshToolbarState = () => {
    captureSelection();
    try {
      setActiveFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
        ul: document.queryCommandState('insertUnorderedList'),
        ol: document.queryCommandState('insertOrderedList'),
      });
      const block = (document.queryCommandValue('formatBlock') || 'p')
        .replace(/[<>]/g, '')
        .toUpperCase();
      if (
        block === 'H1' ||
        block === 'H2' ||
        block === 'H3' ||
        block === 'BLOCKQUOTE' ||
        block === 'P'
      ) {
        setBlockFormat(block);
      } else {
        setBlockFormat('P');
      }
    } catch {
      // Ignore queryCommandState errors when selection is outside editor
    }
  };

  const commitEditorHtml = () => {
    const el = editorRef.current;
    if (!el) return;
    const clean = sanitizeNoteHtml(el.innerHTML);
    lastSyncedRef.current = clean;
    onContentChange(clean);
    refreshToolbarState();
  };

  const execFormat = (command: string, value?: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(command, false, value);
    commitEditorHtml();
  };

  const insertHtmlAtCursor = (htmlSnippet: string) => {
    restoreSelection();
    document.execCommand('insertHTML', false, htmlSnippet);
    commitEditorHtml();
  };

  const handleInsertTable = (rows = 3, cols = 3) => {
    const headerCells = Array.from({ length: cols }, (_, i) => `<th>Column ${i + 1}</th>`).join('');
    const bodyRows = Array.from({ length: rows - 1 }, () => {
      const cells = Array.from({ length: cols }, () => '<td><br /></td>').join('');
      return `<tr>${cells}</tr>`;
    }).join('');
    insertHtmlAtCursor(
      `<table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table><p><br /></p>`
    );
    setOpenMenu(null);
  };

  const handleInsertChecklist = () => {
    insertHtmlAtCursor(
      '<ul class="docs-checklist"><li><input type="checkbox" class="docs-checkbox" /> To-do item</li></ul>'
    );
    setOpenMenu(null);
  };

  const handleInsertCallout = () => {
    insertHtmlAtCursor(
      '<blockquote class="docs-callout"><strong>Key note:</strong> Write an important takeaway here…</blockquote><p><br /></p>'
    );
    setOpenMenu(null);
  };

  const handleInsertDivider = () => {
    insertHtmlAtCursor('<hr /><p><br /></p>');
    setOpenMenu(null);
  };

  const handleInsertDate = () => {
    const label = new Date().toLocaleDateString(undefined, { dateStyle: 'medium' });
    insertHtmlAtCursor(`<strong>${label}</strong>&nbsp;`);
    setOpenMenu(null);
  };

  const handleApplyLink = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = linkUrl.trim();
    if (!raw) return;
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const safeLabel = (linkLabel.trim() || href)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const safeHref = href.replace(/"/g, '&quot;');
    insertHtmlAtCursor(
      `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${safeLabel}</a>&nbsp;`
    );
    setLinkUrl('');
    setLinkLabel('');
    setLinkBarOpen(false);
  };

  const handleReplaceAll = () => {
    if (!findQuery) return;
    const el = editorRef.current;
    if (!el) return;

    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'gi');
    let replacements = 0;

    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      textNodes.push(current as Text);
      current = walker.nextNode();
    }

    for (const node of textNodes) {
      const val = node.nodeValue || '';
      const matches = val.match(regex);
      if (matches?.length) {
        replacements += matches.length;
        node.nodeValue = val.replace(regex, replaceText);
      }
    }

    if (replacements > 0) {
      commitEditorHtml();
      setFindFeedback(`Replaced ${replacements} match${replacements === 1 ? '' : 'es'}.`);
    } else {
      setFindFeedback('No matches found.');
    }
  };

  const handleExportHtml = () => {
    const safeTitle = (title || 'note').replace(/[^\w\- ]+/g, '');
    const docHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${safeTitle}</title><style>body{font-family:system-ui,sans-serif;max-width:780px;margin:40px auto;padding:0 20px;line-height:1.65;color:#111}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:6px 10px;text-align:left}</style></head><body><h1>${safeTitle}</h1>${normalizedHtml}</body></html>`;
    const blob = new Blob([docHtml], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeTitle || 'note'}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    setOpenMenu(null);
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'checkbox') {
      const checkbox = target as HTMLInputElement;
      if (checkbox.checked) {
        checkbox.setAttribute('checked', 'checked');
      } else {
        checkbox.removeAttribute('checked');
      }
      commitEditorHtml();
    }
    refreshToolbarState();
  };

  const handleJumpToHeading = (headingIndex: number) => {
    const el = editorRef.current;
    if (!el) return;
    const nodes = el.querySelectorAll('h1, h2, h3');
    const target = nodes[headingIndex] as HTMLElement | undefined;
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setFindOpen((v) => !v);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      execFormat(e.shiftKey ? 'outdent' : 'indent');
    }
  };

  const toolbarBtnClass = (active = false) =>
    `inline-flex h-7 w-7 items-center justify-center rounded-md text-xs transition-colors ${
      active
        ? 'bg-[#6c5ce7] text-white'
        : 'text-[#c8cddb] hover:bg-[#2a2f3e] hover:text-white'
    }`;

  const menuBtnClass = (name: MenuName) =>
    `rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
      openMenu === name
        ? 'bg-[#282d3c] text-white'
        : 'text-[#c4cad8] hover:bg-[#212532] hover:text-white'
    }`;

  const menuItemClass =
    'flex w-full items-center justify-between gap-4 rounded-md px-3 py-1.5 text-left text-xs text-[#e2e6f0] transition-colors hover:bg-[#6c5ce7] hover:text-white';

  const zoomScale = Number(zoom) / 100;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {/* Google Docs Style Menu Bar */}
      <div
        ref={menuContainerRef}
        className="no-print relative flex flex-wrap items-center justify-between gap-2 border-b border-[#252a38] bg-[#141720] px-3 py-1.5"
      >
        <div className="flex flex-wrap items-center gap-0.5">
          {/* File Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
              className={menuBtnClass('file')}
            >
              File
            </button>
            {openMenu === 'file' && (
              <div className="absolute top-full left-0 z-40 mt-1 w-56 rounded-xl border border-[#2d3344] bg-[#191d28] p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    onCreateNewNote();
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>New document</span>
                </button>
                <div className="my-1 border-t border-[#262b38]" />
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenGoogleExport('doc-direct');
                  }}
                  className={menuItemClass}
                >
                  <span>Save as new Google Doc…</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenGoogleExport('slides-notes');
                  }}
                  className={menuItemClass}
                >
                  <span>Make Google Slides (Notes)…</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenGoogleExport('slides-cards');
                  }}
                  className={menuItemClass}
                >
                  <span>Make Google Slides (Note cards)…</span>
                </button>
                <div className="my-1 border-t border-[#262b38]" />
                <button
                  type="button"
                  onClick={() => {
                    onExportTxt();
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Download as .txt</span>
                </button>
                <button type="button" onClick={handleExportHtml} className={menuItemClass}>
                  <span>Download as .html</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    window.print();
                  }}
                  className={menuItemClass}
                >
                  <span>Print / Save as PDF</span>
                </button>
              </div>
            )}
          </div>

          {/* Edit Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'edit' ? null : 'edit')}
              className={menuBtnClass('edit')}
            >
              Edit
            </button>
            {openMenu === 'edit' && (
              <div className="absolute top-full left-0 z-40 mt-1 w-48 rounded-xl border border-[#2d3344] bg-[#191d28] p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    execFormat('undo');
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Undo</span>
                  <span className="text-[10px] opacity-65">Ctrl+Z</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    execFormat('redo');
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Redo</span>
                  <span className="text-[10px] opacity-65">Ctrl+Y</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    execFormat('selectAll');
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Select all</span>
                  <span className="text-[10px] opacity-65">Ctrl+A</span>
                </button>
                <div className="my-1 border-t border-[#262b38]" />
                <button
                  type="button"
                  onClick={() => {
                    setFindOpen(true);
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Find &amp; replace</span>
                  <span className="text-[10px] opacity-65">Ctrl+F</span>
                </button>
              </div>
            )}
          </div>

          {/* Insert Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'insert' ? null : 'insert')}
              className={menuBtnClass('insert')}
            >
              Insert
            </button>
            {openMenu === 'insert' && (
              <div className="absolute top-full left-0 z-40 mt-1 w-52 rounded-xl border border-[#2d3344] bg-[#191d28] p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => handleInsertTable(3, 3)}
                  className={menuItemClass}
                >
                  <span>Table (3 × 3)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertTable(4, 2)}
                  className={menuItemClass}
                >
                  <span>2-Column Vocab Table</span>
                </button>
                <button type="button" onClick={handleInsertChecklist} className={menuItemClass}>
                  <span>Interactive checklist</span>
                </button>
                <button type="button" onClick={handleInsertCallout} className={menuItemClass}>
                  <span>Key takeaway box</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    captureSelection();
                    setLinkBarOpen(true);
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Web link</span>
                </button>
                <button type="button" onClick={handleInsertDate} className={menuItemClass}>
                  <span>Today&apos;s date</span>
                </button>
                <button type="button" onClick={handleInsertDivider} className={menuItemClass}>
                  <span>Horizontal line</span>
                </button>
              </div>
            )}
          </div>

          {/* Format Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'format' ? null : 'format')}
              className={menuBtnClass('format')}
            >
              Format
            </button>
            {openMenu === 'format' && (
              <div className="absolute top-full left-0 z-40 mt-1 w-48 rounded-xl border border-[#2d3344] bg-[#191d28] p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    execFormat('bold');
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Bold</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    execFormat('italic');
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Italic</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    execFormat('superscript');
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Superscript</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    execFormat('subscript');
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Subscript</span>
                </button>
                <div className="my-1 border-t border-[#262b38]" />
                <button
                  type="button"
                  onClick={() => {
                    execFormat('removeFormat');
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Clear formatting</span>
                </button>
              </div>
            )}
          </div>

          {/* View Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
              className={menuBtnClass('view')}
            >
              View
            </button>
            {openMenu === 'view' && (
              <div className="absolute top-full left-0 z-40 mt-1 w-52 rounded-xl border border-[#2d3344] bg-[#191d28] p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setShowOutline((v) => !v);
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Document outline</span>
                  <span>{showOutline ? 'On' : 'Off'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPageless((v) => !v);
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Page format</span>
                  <span>{pageless ? 'Pageless' : 'Pages'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTogglePaperLight();
                    setOpenMenu(null);
                  }}
                  className={menuItemClass}
                >
                  <span>Page theme</span>
                  <span>{paperLight ? 'White' : 'Dark'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Google / AI Study Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'google' ? null : 'google')}
              className={menuBtnClass('google')}
            >
              <span className="inline-flex items-center gap-1">
                Google &amp; AI
                <ChevronDown className="h-3 w-3 opacity-75" />
              </span>
            </button>
            {openMenu === 'google' && (
              <div className="absolute top-full left-0 z-40 mt-1 w-60 rounded-xl border border-[#2d3344] bg-[#191d28] p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onGenerateStudyNotes();
                  }}
                  className={menuItemClass}
                >
                  <span>Generate Gemini study notes</span>
                </button>
                <div className="my-1 border-t border-[#262b38]" />
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenGoogleExport('doc-direct');
                  }}
                  className={menuItemClass}
                >
                  <span>New Google Doc project</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenGoogleExport('doc-study');
                  }}
                  className={menuItemClass}
                >
                  <span>New Google Doc (Gemini guide)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenGoogleExport('slides-notes');
                  }}
                  className={menuItemClass}
                >
                  <span>New Google Slides (Notes deck)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenGoogleExport('slides-cards');
                  }}
                  className={menuItemClass}
                >
                  <span>New Google Slides (Note cards)</span>
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowOutline((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${
              showOutline
                ? 'bg-[#262b3b] text-white'
                : 'text-[#9ca3b8] hover:bg-[#212532] hover:text-white'
            }`}
          >
            <PanelLeft className="h-3.5 w-3.5" />
            Outline
          </button>
          <button
            type="button"
            onClick={() => setFindOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors ${
              findOpen
                ? 'bg-[#262b3b] text-white'
                : 'text-[#9ca3b8] hover:bg-[#212532] hover:text-white'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            Find
          </button>
        </div>
      </div>

      {/* Rich Google Docs Formatting Toolbar */}
      <div
        role="toolbar"
        aria-label="Document formatting toolbar"
        className="no-print flex flex-wrap items-center gap-0.5 border-b border-[#252a38] bg-[#181c27] px-3 py-1.5"
      >
        <button
          type="button"
          title="Undo"
          aria-label="Undo"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('undo')}
          className={toolbarBtnClass()}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Redo"
          aria-label="Redo"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('redo')}
          className={toolbarBtnClass()}
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Print document"
          aria-label="Print document"
          onClick={() => window.print()}
          className={toolbarBtnClass()}
        >
          <Printer className="h-3.5 w-3.5" />
        </button>

        <span aria-hidden="true" className="mx-1 h-4 w-px bg-[#2d3242]" />

        <select
          aria-label="Page zoom"
          value={zoom}
          onChange={(e) => setZoom(e.target.value as '90' | '100' | '115' | '125')}
          className="h-7 rounded-md border border-[#2c3140] bg-[#212532] px-1.5 text-xs text-[#e9eaf0] tabular-nums focus:border-[#6c5ce7] focus:outline-none"
        >
          <option value="90">90%</option>
          <option value="100">100%</option>
          <option value="115">115%</option>
          <option value="125">125%</option>
        </select>

        <select
          aria-label="Text style"
          value={blockFormat}
          onChange={(e) => {
            const val = e.target.value as BlockFormat;
            setBlockFormat(val);
            execFormat('formatBlock', val);
          }}
          className="h-7 rounded-md border border-[#2c3140] bg-[#212532] px-2 text-xs text-[#e9eaf0] focus:border-[#6c5ce7] focus:outline-none"
        >
          <option value="P">Normal text</option>
          <option value="H1">Heading 1</option>
          <option value="H2">Heading 2</option>
          <option value="H3">Heading 3</option>
          <option value="BLOCKQUOTE">Quote</option>
        </select>

        <select
          aria-label="Font family"
          value={fontFamily}
          onChange={(e) => setFontFamily(e.target.value)}
          className="hidden h-7 rounded-md border border-[#2c3140] bg-[#212532] px-2 text-xs text-[#e9eaf0] focus:border-[#6c5ce7] focus:outline-none sm:inline-block"
        >
          {FONT_FAMILIES.map((f) => (
            <option key={f.label} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Base text size"
          value={fontSize}
          onChange={(e) => setFontSize(e.target.value)}
          className="h-7 rounded-md border border-[#2c3140] bg-[#212532] px-1.5 text-xs text-[#e9eaf0] tabular-nums focus:border-[#6c5ce7] focus:outline-none"
        >
          <option value="13px">13</option>
          <option value="15px">15</option>
          <option value="17px">17</option>
          <option value="19px">19</option>
        </select>

        <span aria-hidden="true" className="mx-1 h-4 w-px bg-[#2d3242]" />

        <button
          type="button"
          title="Bold"
          aria-label="Bold"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('bold')}
          className={toolbarBtnClass(activeFormats.bold)}
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Italic"
          aria-label="Italic"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('italic')}
          className={toolbarBtnClass(activeFormats.italic)}
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Underline"
          aria-label="Underline"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('underline')}
          className={toolbarBtnClass(activeFormats.underline)}
        >
          <Underline className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Strikethrough"
          aria-label="Strikethrough"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('strikeThrough')}
          className={toolbarBtnClass(activeFormats.strike)}
        >
          <Strikethrough className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Superscript"
          aria-label="Superscript"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('superscript')}
          className={toolbarBtnClass()}
        >
          <Superscript className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Subscript"
          aria-label="Subscript"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('subscript')}
          className={toolbarBtnClass()}
        >
          <Subscript className="h-3.5 w-3.5" />
        </button>

        <label
          title="Text color"
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs text-[#c8cddb] transition-colors hover:bg-[#2a2f3e] hover:text-white"
        >
          <Palette className="h-3.5 w-3.5" />
          <input
            type="color"
            aria-label="Text color"
            defaultValue="#4f46e5"
            onChange={(e) => execFormat('foreColor', e.target.value)}
            className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>

        <label
          title="Highlight color"
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs text-[#c8cddb] transition-colors hover:bg-[#2a2f3e] hover:text-white"
        >
          <Highlighter className="h-3.5 w-3.5" />
          <input
            type="color"
            aria-label="Highlight color"
            defaultValue="#fef08a"
            onChange={(e) => execFormat('hiliteColor', e.target.value)}
            className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>

        <span aria-hidden="true" className="mx-1 h-4 w-px bg-[#2d3242]" />

        <button
          type="button"
          title="Insert link"
          aria-label="Insert link"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            captureSelection();
            setLinkBarOpen((v) => !v);
          }}
          className={toolbarBtnClass(linkBarOpen)}
        >
          <Link2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Insert 3x3 table"
          aria-label="Insert table"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleInsertTable(3, 3)}
          className={toolbarBtnClass()}
        >
          <Table2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Insert checklist"
          aria-label="Insert checklist"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleInsertChecklist}
          className={toolbarBtnClass()}
        >
          <CheckSquare className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Bulleted list"
          aria-label="Bulleted list"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('insertUnorderedList')}
          className={toolbarBtnClass(activeFormats.ul)}
        >
          <List className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Numbered list"
          aria-label="Numbered list"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('insertOrderedList')}
          className={toolbarBtnClass(activeFormats.ol)}
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Quote block"
          aria-label="Quote block"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() =>
            execFormat('formatBlock', blockFormat === 'BLOCKQUOTE' ? 'P' : 'BLOCKQUOTE')
          }
          className={toolbarBtnClass(blockFormat === 'BLOCKQUOTE')}
        >
          <Quote className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Insert callout box"
          aria-label="Insert callout box"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleInsertCallout}
          className={toolbarBtnClass()}
        >
          <Sparkles className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Insert horizontal divider"
          aria-label="Insert divider"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleInsertDivider}
          className={toolbarBtnClass()}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Insert today's date"
          aria-label="Insert today's date"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleInsertDate}
          className={toolbarBtnClass()}
        >
          <Calendar className="h-3.5 w-3.5" />
        </button>

        <span aria-hidden="true" className="mx-1 h-4 w-px bg-[#2d3242]" />

        <button
          type="button"
          title="Align left"
          aria-label="Align left"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('justifyLeft')}
          className={toolbarBtnClass()}
        >
          <AlignLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Align center"
          aria-label="Align center"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('justifyCenter')}
          className={toolbarBtnClass()}
        >
          <AlignCenter className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Align right"
          aria-label="Align right"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('justifyRight')}
          className={toolbarBtnClass()}
        >
          <AlignRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Justify"
          aria-label="Justify"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('justifyFull')}
          className={toolbarBtnClass()}
        >
          <AlignJustify className="h-3.5 w-3.5" />
        </button>

        <select
          aria-label="Line spacing"
          value={lineSpacing}
          onChange={(e) => setLineSpacing(e.target.value as '1.45' | '1.7' | '2')}
          className="h-7 rounded-md border border-[#2c3140] bg-[#212532] px-1.5 text-xs text-[#e9eaf0] tabular-nums focus:border-[#6c5ce7] focus:outline-none"
        >
          <option value="1.45">1.15× space</option>
          <option value="1.7">1.5× space</option>
          <option value="2">2.0× space</option>
        </select>

        <button
          type="button"
          title="Decrease indent"
          aria-label="Decrease indent"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('outdent')}
          className={toolbarBtnClass()}
        >
          <Outdent className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Increase indent"
          aria-label="Increase indent"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('indent')}
          className={toolbarBtnClass()}
        >
          <Indent className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Clear formatting"
          aria-label="Clear formatting"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('removeFormat')}
          className={toolbarBtnClass()}
        >
          <Eraser className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Inline Insert Link Bar */}
      {linkBarOpen && (
        <form
          onSubmit={handleApplyLink}
          className="no-print flex flex-wrap items-center gap-2 border-b border-[#252a38] bg-[#141720] px-4 py-2"
        >
          <input
            type="text"
            value={linkLabel}
            onChange={(e) => setLinkLabel(e.target.value)}
            placeholder="Link text (optional)"
            className="min-w-[140px] flex-1 rounded-md border border-[#2c3140] bg-[#1b1f2c] px-2.5 py-1 text-xs text-white focus:border-[#6c5ce7] focus:outline-none"
          />
          <input
            type="text"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://example.com"
            required
            className="min-w-[200px] flex-2 rounded-md border border-[#2c3140] bg-[#1b1f2c] px-2.5 py-1 text-xs text-white focus:border-[#6c5ce7] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-md bg-[#6c5ce7] px-3 py-1 text-xs font-medium text-white hover:bg-[#5b4bd4]"
          >
            Insert link
          </button>
          <button
            type="button"
            onClick={() => setLinkBarOpen(false)}
            aria-label="Close link bar"
            className="inline-flex h-6 w-6 items-center justify-center rounded text-[#8f96ab] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      )}

      {/* Inline Find & Replace Bar */}
      {findOpen && (
        <div className="no-print flex flex-wrap items-center gap-2 border-b border-[#252a38] bg-[#141720] px-4 py-2">
          <input
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Find in document…"
            className="min-w-[150px] flex-1 rounded-md border border-[#2c3140] bg-[#1b1f2c] px-2.5 py-1 text-xs text-white focus:border-[#6c5ce7] focus:outline-none"
          />
          <input
            type="text"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace with…"
            className="min-w-[150px] flex-1 rounded-md border border-[#2c3140] bg-[#1b1f2c] px-2.5 py-1 text-xs text-white focus:border-[#6c5ce7] focus:outline-none"
          />
          <button
            type="button"
            disabled={!findQuery}
            onClick={handleReplaceAll}
            className="rounded-md bg-[#6c5ce7] px-3 py-1 text-xs font-medium text-white hover:bg-[#5b4bd4] disabled:opacity-45"
          >
            Replace all
          </button>
          {findFeedback && <span className="text-xs text-[#9ca3b8]">{findFeedback}</span>}
          <button
            type="button"
            onClick={() => {
              setFindOpen(false);
              setFindFeedback('');
            }}
            aria-label="Close find and replace"
            className="ml-auto inline-flex h-6 w-6 items-center justify-center rounded text-[#8f96ab] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Document Workspace Body (Outline + Page Canvas) */}
      <div
        className={`flex min-h-[540px] flex-1 ${
          paperLight ? 'bg-[#e8ecf4]' : 'bg-[#101219]'
        }`}
      >
        {/* Document Outline Left Margin */}
        {showOutline && (
          <aside
            aria-label="Document outline"
            className={`no-print hidden w-[210px] shrink-0 border-r p-3.5 md:block ${
              paperLight
                ? 'border-[#d3dae6] bg-[#f4f6fa] text-[#334155]'
                : 'border-[#232734] bg-[#13161f] text-[#b5bac9]'
            }`}
          >
            <div className="text-xs font-semibold">Document outline</div>
            {outlineHeadings.length === 0 ? (
              <p
                className={`mt-2.5 text-xs leading-relaxed ${
                  paperLight ? 'text-[#64748b]' : 'text-[#7c8399]'
                }`}
              >
                Headings you add (H1–H3) or generate with Gemini appear here for quick jumping.
              </p>
            ) : (
              <nav className="mt-2.5 space-y-1">
                {outlineHeadings.map((h) => (
                  <button
                    key={`${h.index}-${h.text}`}
                    type="button"
                    onClick={() => handleJumpToHeading(h.index)}
                    style={{ paddingLeft: `${(h.level - 1) * 10 + 6}px` }}
                    className={`block w-full truncate rounded-md py-1 pr-2 text-left text-xs transition-colors ${
                      paperLight
                        ? 'hover:bg-[#e2e8f0] hover:text-[#0f172a]'
                        : 'hover:bg-[#1e2330] hover:text-white'
                    } ${h.level === 1 ? 'font-semibold' : 'font-normal'}`}
                  >
                    {h.text}
                  </button>
                ))}
              </nav>
            )}
          </aside>
        )}

        {/* Document Page Area */}
        <div id="noteEditor" className="flex-1 overflow-x-auto p-4 sm:p-7">
          {/* Subtle Paper Ruler (when in page mode) */}
          {!pageless && (
            <div
              aria-hidden="true"
              style={{ maxWidth: `${Math.round(816 * zoomScale)}px` }}
              className={`no-print mx-auto mb-1.5 hidden h-4 items-end justify-between border-b px-10 text-[10px] tabular-nums sm:flex ${
                paperLight
                  ? 'border-[#cbd5e1] text-[#64748b]'
                  : 'border-[#2b3040] text-[#7c8399]'
              }`}
            >
              {[1, 2, 3, 4, 5, 6, 7].map((inch) => (
                <span key={inch}>{inch}</span>
              ))}
            </div>
          )}

          <div
            style={{
              maxWidth: pageless ? '100%' : `${Math.round(816 * zoomScale)}px`,
            }}
            className={`print-sheet mx-auto min-h-[560px] rounded-lg border px-6 py-8 transition-colors sm:px-14 sm:py-11 ${
              paperLight
                ? 'border-[#cfd6e3] bg-white text-[#1e2430] shadow-sm'
                : 'border-[#272c3a] bg-[#181c27] text-[#e9eaf0]'
            }`}
          >
            <input
              type="text"
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              placeholder="Untitled document"
              aria-label="Document title"
              className={`font-display w-full border-0 border-b bg-transparent pb-3 text-2xl font-semibold tracking-tight focus:outline-none sm:text-[28px] ${
                paperLight
                  ? 'border-[#e2e8f0] text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#4f46e5]'
                  : 'border-[#282d3b] text-[#f4f5f8] placeholder:text-[#6f768a] focus:border-[#7b6cf6]'
              }`}
            />

            <div className="relative mt-6">
              {empty && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute top-0 left-0 text-[15px] leading-relaxed ${
                    paperLight ? 'text-[#94a3b8]' : 'text-[#787d8f]'
                  }`}
                >
                  Start taking notes here, type / insert tables &amp; checklists, or use Import &amp; Audio Listener above…
                </div>
              )}

              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                role="textbox"
                aria-multiline="true"
                aria-label="Note document editor"
                onInput={commitEditorHtml}
                onKeyUp={refreshToolbarState}
                onMouseUp={refreshToolbarState}
                onClick={handleEditorClick}
                onKeyDown={handleKeyDown}
                style={{
                  fontFamily,
                  fontSize: `${Math.round(parseInt(fontSize, 10) * zoomScale)}px`,
                  lineHeight: lineSpacing,
                }}
                className={`docs-canvas min-h-[420px] focus:outline-none ${
                  paperLight ? 'docs-canvas-light' : 'docs-canvas-dark'
                }`}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Quiet Footer */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-[#252a38] bg-[#141720] px-4 py-2 text-xs text-[#8f96ab]">
        <span>
          {pageless ? 'Pageless view' : 'Page view'} · {paperLight ? 'White sheet' : 'Dark sheet'}
        </span>
        <span className="tabular-nums">
          {stats.words} {stats.words === 1 ? 'word' : 'words'} · {stats.chars}{' '}
          {stats.chars === 1 ? 'character' : 'characters'}
          {stats.words > 0 ? ` · ~${stats.readMinutes} min read` : ''}
        </span>
      </div>
    </div>
  );
};
