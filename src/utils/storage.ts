import type { AppState, NoteItem } from '../types';

export const STORAGE_KEY = 'classroom-notes-v1';

export const CLASS_ACCENTS = [
  '#6c5ce7',
  '#249d84',
  '#dd8d36',
  '#d45c85',
  '#3e83d5',
  '#8c68b4',
] as const;

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function createFreshNote(overrides?: Partial<NoteItem>): NoteItem {
  return {
    id: uid(),
    title: 'Untitled lesson',
    notes: '',
    transcript: '',
    source: '',
    date: new Date().toISOString(),
    ...overrides,
  };
}

export function createDefaultState(): AppState {
  const classes = ['Math', 'English', 'Science', 'History'].map((name) => ({
    id: uid(),
    name,
    notes: [createFreshNote()],
  }));
  return {
    classes,
    active: classes[0].id,
    note: classes[0].notes[0].id,
  };
}

export function loadInitialState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      if (isValidState(parsed)) {
        const activeClass =
          parsed.classes.find((c) => c.id === parsed.active) || parsed.classes[0];
        const activeNote =
          activeClass.notes.find((n) => n.id === parsed.note) || activeClass.notes[0];
        return {
          classes: parsed.classes,
          active: activeClass.id,
          note: activeNote.id,
        };
      }
    }
  } catch {
    // Ignore invalid stored JSON and initialize default state
  }
  return createDefaultState();
}

export function isValidState(value: unknown): value is AppState {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AppState>;
  if (!Array.isArray(candidate.classes) || candidate.classes.length === 0) return false;
  return candidate.classes.every(
    (c) =>
      c &&
      typeof c === 'object' &&
      typeof c.id === 'string' &&
      typeof c.name === 'string' &&
      Array.isArray(c.notes) &&
      c.notes.length > 0
  );
}

export function saveStateToBrowser(state: AppState): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function triggerFileDownload(data: BlobPart, filename: string, mimeType: string): void {
  const blob = new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
