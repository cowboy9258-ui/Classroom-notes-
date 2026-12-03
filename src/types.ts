export interface PaperField {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

export interface NoteItem {
  id: string;
  title: string;
  notes: string;
  transcript: string;
  source: string;
  date: string;
  assignment?: boolean;
  done?: boolean;
  due?: string;
  paperImages?: string[];
  paperFields?: PaperField[];
}

export interface ClassItem {
  id: string;
  name: string;
  notes: NoteItem[];
}

export interface AppState {
  classes: ClassItem[];
  active: string;
  note: string;
}

export interface AiSourceAsset {
  images?: string[];
  pdf?: string;
  name?: string;
}
