/**
 * Shared Note Balance helpers. The Emotional Notes chart is stored as 12
 * integers (C through B) on JourneyOverviewContent, and as the same
 * "NN. code=value" string the extractor already writes. A print-screen
 * fallback has to land in that same shape so Journey Overview can plot it.
 */

export const NOTE_SCALE_ORDER = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;

export const NOTE_BALANCE_LABEL = "Note Balance - values";
export const EMOTIONAL_NOTES_SOURCE = "Emotional Notes";
export const PAST_EXPERIENCES_LABEL = "Past Experiences - Code/Value";

export const NOTE_BALANCE_SCREENSHOT_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);

export const NOTE_BALANCE_SCREENSHOT_MAX_BYTES = 8 * 1024 * 1024;

export function formatNoteBalanceValues(values: number[]): string {
  return NOTE_SCALE_ORDER.map((code, i) => `${String(i + 1).padStart(2, "0")}. ${code}=${values[i]}`).join(", ");
}

export function parseNoteBalancePairs(raw: string): number[] {
  return [...raw.matchAll(/=(\d+)/g)].map((m) => Number(m[1]));
}

export function isCompleteNoteBalanceValues(values: unknown): values is number[] {
  return (
    Array.isArray(values) &&
    values.length === 12 &&
    values.every((v) => typeof v === "number" && Number.isFinite(v))
  );
}

export function noteBalanceValuesFromStored(opts: { stored: unknown; factValue?: string | null }): number[] | null {
  if (isCompleteNoteBalanceValues(opts.stored)) return opts.stored;
  if (opts.factValue) {
    const parsed = parseNoteBalancePairs(opts.factValue);
    if (parsed.length === 12 && parsed.every((v) => Number.isFinite(v))) return parsed;
  }
  return null;
}

export function hasCompletePastExperiences(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return [...raw.matchAll(/(\d+)\.\s*(\S+?)=(\d+)/g)].length === 12;
}

/**
 * Ask for a print screen only when this round already has Emotional Notes,
 * the 12 Note Balance values are missing, and iEmoWave Full did not already
 * supply a complete Past Experiences table (that table is what Journey
 * Overview plots when it is present).
 */
export function needsNoteBalanceScreenshot(opts: {
  hasEmotionalNotes: boolean;
  noteBalanceComplete: boolean;
  hasPastExperiences: boolean;
}): boolean {
  return opts.hasEmotionalNotes && !opts.noteBalanceComplete && !opts.hasPastExperiences;
}

/**
 * The old "Could not extract: Note Balance - values" line is redundant once
 * EmoSpace is asking for a print screen, and it is stale after that print
 * screen has filled the 12 values. Other missing fields still show.
 */
export function visibleCouldNotExtractFields(
  missingFields: string[],
  opts: { promptShown: boolean; screenshotSaved: boolean },
): string[] {
  if (!opts.promptShown && !opts.screenshotSaved) return missingFields;
  return missingFields.filter((label) => label !== NOTE_BALANCE_LABEL);
}

export function imageMimeFromDataUri(dataUri: string): string {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,/i.exec(dataUri);
  const mime = match?.[1]?.toLowerCase() ?? "image/png";
  return mime === "image/jpg" ? "image/jpeg" : mime;
}

export function bufferToImageDataUri(bytes: Buffer, mimeType: string): string {
  const normalized = !mimeType || mimeType === "image/jpg" ? (mimeType === "image/jpg" ? "image/jpeg" : "image/png") : mimeType;
  return `data:${normalized};base64,${bytes.toString("base64")}`;
}

export function isAllowedNoteBalanceScreenshot(file: { type: string; name: string; size: number }): string | null {
  if (file.size <= 0) return "No image file uploaded.";
  if (file.size > NOTE_BALANCE_SCREENSHOT_MAX_BYTES) return "That image is too large. Please upload a smaller print screen.";
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  const typeOk = NOTE_BALANCE_SCREENSHOT_MIME_TYPES.has(type);
  const nameOk = /\.(png|jpe?g|webp|gif)$/.test(name);
  if (!typeOk && !nameOk) return "Please upload a print screen image (PNG, JPEG, WebP, or GIF).";
  return null;
}

export function screenshotMimeType(file: { type: string; name: string }): string {
  const type = file.type.toLowerCase();
  if (type === "image/jpg") return "image/jpeg";
  if (NOTE_BALANCE_SCREENSHOT_MIME_TYPES.has(type) && type !== "image/jpg") return type;
  const name = file.name.toLowerCase();
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".gif")) return "image/gif";
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  return "image/png";
}
