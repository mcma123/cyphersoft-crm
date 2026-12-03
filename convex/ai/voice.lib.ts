// Voice input rules. Import-free so Node tests can load it.

/** Longest recording the browser keeps, in seconds. */
export const MAX_RECORDING_SECONDS = 120;
/** Upper bound on audio bytes accepted (2 minutes of compressed speech is well under 2 MB). */
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "video/webm": "webm",
};

/** File extension the speech-to-text service uses to detect the format (e.g. Safari records mp4). */
export function audioFileExtension(mimeType: string) {
  return EXTENSIONS[mimeType.split(";")[0].trim().toLowerCase()] ?? "webm";
}

/** "1:05" style timer text. */
export function formatRecordingTime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
