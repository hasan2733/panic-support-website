/**
 * Pre-generated Bangla audio (public/audio/bn/), one MP3 per paragraph/step
 * so playback + transcript highlighting stay in sync on any device — no
 * device Bangla TTS voice needed. Generated at dev time with the free
 * edge-tts bn-BD-NabanitaNeural voice (meditation paused -10%/-2Hz,
technique/Learning -6%/-2Hz, loudness-normalized); English meditation
 * paragraphs use en-US-JennyNeural paused -8%/-2Hz under public/audio/en/. nothing is sent anywhere at runtime.
 * Files are stored base64-encoded (.mp3.b64) because the repo push route
 * used here is text-only; resolveBnAudioSrc decodes to a blob URL once
 * and caches it. Regenerate with scripts/generate-bn-audio.py.
 */
const pad = (idx: number) => String(idx).padStart(2, '0');

export function bnMeditationAudioSrc(meditationId: string, paragraphIdx: number): string {
  return `/audio/bn/meditations/${meditationId}/${pad(paragraphIdx)}.mp3.b64`;
}

export function enMeditationAudioSrc(meditationId: string, paragraphIdx: number): string {
  return `/audio/en/meditations/${meditationId}/${pad(paragraphIdx)}.mp3.b64`;
}

export function bnTechniqueAudioSrc(techniqueId: string, stepIdx: number): string {
  return `/audio/bn/techniques/${techniqueId}/${pad(stepIdx)}.mp3.b64`;
}

/** Learning chapter paragraph: paragraphIndex -1 = section title (00). */
export function bnLearningAudioSrc(docId: string, sectionId: string, paragraphIndex: number): string {
  const slug = docId.replace(/[^a-z0-9]+/gi, '-');
  return `/audio/bn/learning/${slug}/${sectionId}/${pad(paragraphIndex + 1)}.mp3.b64`;
}

const resolvedCache = new Map<string, Promise<string>>();

/** Fetch a .mp3.b64 file and decode it to a playable blob URL (cached). */
export function resolveBnAudioSrc(b64Path: string): Promise<string> {
  let cached = resolvedCache.get(b64Path);
  if (!cached) {
    cached = fetch(b64Path)
      .then((res) => {
        if (!res.ok) throw new Error(`audio ${res.status}`);
        return res.text();
      })
      .then((text) => {
        const binary = atob(text.replace(/\s+/g, ''));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        return URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
      });
    resolvedCache.set(b64Path, cached);
    cached.catch(() => resolvedCache.delete(b64Path));
  }
  return cached;
}


/** Tiny silent WAV used only to unlock an <audio> element inside the
    tap gesture, before the async base64 decode resolves. Without it,
    play() after the await can be rejected as not user-initiated.
    Served as a blob: URL because the hosting CSP media-src allows
    blob: but not data:. */
const SILENT_WAV_BASE64 =
  'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

let primerUrl: string | null = null;

export function silentAudioPrimerSrc(): string {
  if (!primerUrl) {
    try {
      const binary = atob(SILENT_WAV_BASE64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1)
        bytes[i] = binary.charCodeAt(i);
      primerUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    } catch {
      primerUrl = `data:audio/wav;base64,${SILENT_WAV_BASE64}`;
    }
  }
  return primerUrl;
}

/** Call synchronously from the tap handler. Handlers for the real
    clip must ignore primer ended/error events until the real src
    is assigned. */
export function primeAudioElement(audio: HTMLAudioElement): void {
  try {
    audio.src = silentAudioPrimerSrc();
    const played = audio.play();
    if (played) void played.catch(() => {});
  } catch {
    /* the real clip attempt below still runs and reports honestly */
  }
}
