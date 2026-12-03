export interface StudyNotesPayload {
  text?: string;
  images?: string[];
  pdf?: string;
  kind: 'voice' | 'source' | 'scan' | 'document';
}

export interface GeneratedSlidePlan {
  deckTitle: string;
  subtitle: string;
  slides: Array<{
    heading: string;
    bullets: string[];
    speakerNotes?: string;
  }>;
}

export async function requestGeminiStudyNotes(
  payload: StudyNotesPayload
): Promise<string> {
  const response = await fetch('/api/study-notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: payload.text || '',
      images: (payload.images || []).slice(0, 12),
      pdf: payload.pdf,
      kind: payload.kind,
    }),
    signal: AbortSignal.timeout(180000),
  });

  const rawBody = await response.text();
  let parsed: { notes?: string; error?: string } = {};
  try {
    parsed = JSON.parse(rawBody) as { notes?: string; error?: string };
  } catch {
    if (!response.ok) {
      throw new Error(`Server returned HTTP ${response.status}`);
    }
    throw new Error('Unexpected response from study notes service.');
  }

  if (!response.ok || !parsed.notes) {
    throw new Error(parsed.error || 'No study notes were returned by Gemini.');
  }

  return parsed.notes;
}

export async function requestGeminiSlidesPlan(payload: {
  title?: string;
  text: string;
  images?: string[];
  pdf?: string;
  mode: 'notes' | 'notecards';
}): Promise<GeneratedSlidePlan> {
  const response = await fetch('/api/google-slides-plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: payload.title || '',
      text: payload.text || '',
      images: (payload.images || []).slice(0, 12),
      pdf: payload.pdf,
      mode: payload.mode,
    }),
    signal: AbortSignal.timeout(180000),
  });

  const rawBody = await response.text();
  let parsed: (GeneratedSlidePlan & { error?: string }) | null = null;
  try {
    parsed = JSON.parse(rawBody) as GeneratedSlidePlan & { error?: string };
  } catch {
    if (!response.ok) {
      throw new Error(`Server returned HTTP ${response.status}`);
    }
    throw new Error('Unexpected response from Google Slides planner.');
  }

  if (!response.ok || !parsed?.slides?.length) {
    throw new Error(parsed?.error || 'Could not generate slides content.');
  }

  return parsed;
}
