import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EXTRACT_UPLOAD_TIMEOUT_MS, extractUploadTimeoutMessage, isAbortError } from "./uploadTimeout.ts";

describe("upload timeout", () => {
  it("uses a finite timeout so Extracting cannot hang forever", () => {
    assert.ok(EXTRACT_UPLOAD_TIMEOUT_MS >= 60_000);
    assert.ok(EXTRACT_UPLOAD_TIMEOUT_MS <= 300_000);
    assert.match(extractUploadTimeoutMessage(), /timed out/i);
  });

  it("recognises an aborted fetch", () => {
    const err = new DOMException("Aborted", "AbortError");
    assert.equal(isAbortError(err), true);
    assert.equal(isAbortError(new Error("Network error.")), false);
  });
});
