import React, { useEffect, useRef, useState } from 'react';
import { Mic, Plus, Sparkles, Square } from 'lucide-react';
import { requestGeminiStudyNotes } from '../utils/studyNotesApi';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

interface LectureRecorderProps {
  noteId: string;
  transcript: string;
  recording: boolean;
  onRecordingChange: (recording: boolean) => void;
  onTranscriptChange: (noteId: string, nextTranscript: string) => void;
  onDeliverNotesToDoc: (params: {
    targetNoteId: string;
    content: string;
    createNewPage: boolean;
    newPageTitle?: string;
  }) => void;
}

export const LectureRecorder: React.FC<LectureRecorderProps> = ({
  noteId,
  transcript,
  recording,
  onRecordingChange,
  onTranscriptChange,
  onDeliverNotesToDoc,
}) => {
  const [status, setStatus] = useState('Ready to listen');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioExt, setAudioExt] = useState<'webm' | 'm4a' | 'ogg'>('webm');
  const [aiBusy, setAiBusy] = useState(false);
  const [destination, setDestination] = useState<'current' | 'new-page'>('current');

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionActiveRef = useRef(false);
  const recordingFlagRef = useRef(false);
  const sessionNoteIdRef = useRef(noteId);
  const liveTranscriptRef = useRef(transcript);

  useEffect(() => {
    if (!recording) {
      liveTranscriptRef.current = transcript;
    }
  }, [transcript, recording]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (recordingFlagRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const stopRecording = () => {
    recordingFlagRef.current = false;
    recognitionActiveRef.current = false;
    onRecordingChange(false);

    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore speech recognition stop errors
    }

    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.stop();
    }

    streamRef.current?.getTracks().forEach((track) => track.stop());
    setStatus('Stopped. Transcript saved below and audio ready to play or download.');
  };

  const startRecording = async () => {
    if (recordingFlagRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      sessionNoteIdRef.current = noteId;
      liveTranscriptRef.current = transcript;
      chunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);
        setAudioExt(
          blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
        );
      };

      recorder.start(1000);
      recordingFlagRef.current = true;
      onRecordingChange(true);

      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        setStatus('Recording audio; live transcription is unavailable in this browser.');
        return;
      }

      const recognition = new SR();
      recognitionRef.current = recognition;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';
      recognitionActiveRef.current = true;

      recognition.onresult = (e) => {
        let interim = '';
        let appended = false;
        let current = liveTranscriptRef.current;

        for (let i = e.resultIndex; i < e.results.length; i++) {
          const segment = e.results[i][0].transcript;
          if (e.results[i].isFinal) {
            current = current ? `${current} ${segment}` : segment;
            appended = true;
          } else {
            interim += segment;
          }
        }

        if (appended) {
          liveTranscriptRef.current = current;
          onTranscriptChange(sessionNoteIdRef.current, current);
        }

        setStatus(
          interim ? `Listening: ${interim}` : 'Listening and transcribing…'
        );
      };

      recognition.onerror = (e) => {
        setStatus(`Audio recording continues; speech recognition: ${e.error}`);
        if (
          ['not-allowed', 'service-not-allowed', 'network', 'audio-capture'].includes(
            e.error
          )
        ) {
          recognitionActiveRef.current = false;
        }
      };

      recognition.onend = () => {
        if (recordingFlagRef.current && recognitionActiveRef.current) {
          try {
            recognition.start();
          } catch {
            // Ignore restart failure
          }
        }
      };

      try {
        recognition.start();
        setStatus('Listening and transcribing…');
      } catch {
        setStatus('Recording audio only; transcription could not start.');
      }
    } catch (err: unknown) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      const message = err instanceof Error ? err.message : 'Microphone unavailable.';
      setStatus(`Cannot start microphone: ${message}`);
    }
  };

  const handleGenerateStudyNotes = async () => {
    const targetNoteId = noteId;
    if (!transcript.trim()) {
      setStatus('Record or type a lecture transcript first.');
      return;
    }
    setAiBusy(true);
    setStatus('Gemini is organizing your lecture transcript into study notes…');
    try {
      const notes = await requestGeminiStudyNotes({
        text: transcript,
        kind: 'voice',
      });
      onDeliverNotesToDoc({
        targetNoteId,
        content: notes,
        createNewPage: destination === 'new-page',
        newPageTitle: `Lecture Notes – ${new Date().toLocaleDateString()}`,
      });
      setStatus('Gemini study notes added to your Document page.');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Request failed.';
      setStatus(`Gemini generation failed: ${message}`);
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-[0.9fr_1.3fr]">
      {/* Left Column: Audio Controls & Playback */}
      <section className="flex flex-col justify-between rounded-xl border border-[#252a38] bg-[#13161f] p-5">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Audio listener &amp; live transcription
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#8f96ab]">
            Get permission before recording class audio. Everything transcribed here stays cleanly on this Audio Listener page until you send study notes to your Document.
          </p>

          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={recording}
              onClick={startRecording}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#5b4bd4] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Mic className="h-4 w-4" />
              Start listening
            </button>
            <button
              type="button"
              disabled={!recording}
              onClick={stopRecording}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#2c3140] bg-[#212636] px-4 py-2.5 text-xs font-medium text-[#e9eaf0] transition-colors hover:bg-[#2a3044] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Square className="h-4 w-4" />
              Stop
            </button>
          </div>

          <div
            role="status"
            className={`mt-4 rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
              recording
                ? 'border-[#7c3542] bg-[#28151b] font-medium text-[#ff9aa8]'
                : 'border-[#262b38] bg-[#181c27] text-[#a9b0c2]'
            }`}
          >
            {status}
          </div>
        </div>

        {audioUrl && (
          <div className="mt-5 space-y-2.5 border-t border-[#242834] pt-4">
            <div className="text-xs font-medium text-white">Recorded session audio</div>
            <audio controls src={audioUrl} className="w-full" />
            <a
              href={audioUrl}
              download={`lecture.${audioExt}`}
              className="inline-block text-xs font-medium text-[#b9aaff] underline hover:text-white"
            >
              Download recorded audio (.{audioExt})
            </a>
          </div>
        )}
      </section>

      {/* Right Column: Full Transcript Editor & Gemini Study Notes */}
      <section className="flex flex-col justify-between rounded-xl border border-[#252a38] bg-[#13161f] p-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Lecture transcript</h3>
            {transcript.trim() && (
              <span className="text-xs text-[#8f96ab] tabular-nums">
                {transcript.trim().split(/\s+/).length.toLocaleString()} words
              </span>
            )}
          </div>

          <textarea
            value={transcript}
            onChange={(e) => onTranscriptChange(noteId, e.target.value)}
            placeholder="Live speech transcription appears here while listening. You can also paste or edit a lecture transcript directly."
            aria-label="Lecture transcript"
            className="mt-3 min-h-[280px] w-full resize-y rounded-lg border border-[#2c3140] bg-[#181c27] p-3.5 text-xs leading-relaxed text-[#e9eaf0] placeholder:text-[#6f768a] focus:border-[#6c5ce7] focus:outline-none"
          />
        </div>

        <div className="mt-4 space-y-3 border-t border-[#242834] pt-4">
          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#181c27] p-1">
            <button
              type="button"
              onClick={() => setDestination('current')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                destination === 'current'
                  ? 'bg-[#2a3042] text-white'
                  : 'text-[#8f96ab] hover:text-white'
              }`}
            >
              Current Document page
            </button>
            <button
              type="button"
              onClick={() => setDestination('new-page')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                destination === 'new-page'
                  ? 'bg-[#2a3042] text-white'
                  : 'text-[#8f96ab] hover:text-white'
              }`}
            >
              Create new Note page
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={aiBusy}
              onClick={handleGenerateStudyNotes}
              className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#7b6cf6] bg-[#6c5ce7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#5b4bd4] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {aiBusy ? 'Generating Gemini notes…' : 'Make Gemini study notes'}
            </button>
            <button
              type="button"
              disabled={!transcript.trim()}
              onClick={() =>
                onDeliverNotesToDoc({
                  targetNoteId: noteId,
                  content: transcript,
                  createNewPage: destination === 'new-page',
                  newPageTitle: `Lecture Transcript – ${new Date().toLocaleDateString()}`,
                })
              }
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2c3140] bg-[#212636] px-3.5 py-2.5 text-xs font-medium text-[#e9eaf0] transition-colors hover:bg-[#2a3044] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              Add raw transcript
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
