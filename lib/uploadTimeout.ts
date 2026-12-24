/**
 * Client-side cap for one /api/extract-facts request. Extraction of a full
 * vendor PDF (including the existing paraphrase / chart-read steps) can take
 * a while, so this is long enough for a complete file and short enough that
 * a hung request cannot leave the button on "Extracting…" forever.
 */
export const EXTRACT_UPLOAD_TIMEOUT_MS = 240_000;

export function extractUploadTimeoutMessage(): string {
  return "Upload timed out before extraction finished. Please try again with the same file.";
}

export function isAbortError(err: unknown): boolean {
  return (err instanceof DOMException && err.name === "AbortError") || (err instanceof Error && err.name === "AbortError");
}
