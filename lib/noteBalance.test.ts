import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bufferToImageDataUri,
  formatNoteBalanceValues,
  hasCompletePastExperiences,
  imageMimeFromDataUri,
  isAllowedNoteBalanceScreenshot,
  isCompleteNoteBalanceValues,
  needsNoteBalanceScreenshot,
  visibleCouldNotExtractFields,
  noteBalanceValuesFromStored,
  parseNoteBalancePairs,
  screenshotMimeType,
} from "./noteBalance.ts";

const TWELVE = [4, 7, 5, 6, 8, 3, 9, 2, 5, 7, 4, 6];

describe("formatNoteBalanceValues", () => {
  it("writes the same NN. code=value list the PDF extractor already stores", () => {
    assert.equal(
      formatNoteBalanceValues(TWELVE),
      "01. C=4, 02. C#=7, 03. D=5, 04. D#=6, 05. E=8, 06. F=3, 07. F#=9, 08. G=2, 09. G#=5, 10. A=7, 11. A#=4, 12. B=6",
    );
  });
});

describe("parseNoteBalancePairs", () => {
  it("reads the 12 values back out of the stored string", () => {
    assert.deepEqual(parseNoteBalancePairs(formatNoteBalanceValues(TWELVE)), TWELVE);
  });
});

describe("isCompleteNoteBalanceValues", () => {
  it("accepts exactly 12 finite numbers", () => {
    assert.equal(isCompleteNoteBalanceValues(TWELVE), true);
  });

  it("rejects a missing, short, or non-numeric list", () => {
    assert.equal(isCompleteNoteBalanceValues(null), false);
    assert.equal(isCompleteNoteBalanceValues(TWELVE.slice(0, 6)), false);
    assert.equal(isCompleteNoteBalanceValues([...TWELVE.slice(0, 11), "x"]), false);
  });
});

describe("noteBalanceValuesFromStored", () => {
  it("prefers the Journey Overview array and falls back to the old fact text", () => {
    assert.deepEqual(noteBalanceValuesFromStored({ stored: TWELVE, factValue: null }), TWELVE);
    assert.deepEqual(
      noteBalanceValuesFromStored({ stored: null, factValue: formatNoteBalanceValues(TWELVE) }),
      TWELVE,
    );
    assert.equal(noteBalanceValuesFromStored({ stored: [1, 2, 3], factValue: null }), null);
  });
});

describe("needsNoteBalanceScreenshot", () => {
  it("asks only when Emotional Notes is on the round and Note Balance is missing", () => {
    assert.equal(
      needsNoteBalanceScreenshot({
        hasEmotionalNotes: true,
        noteBalanceComplete: false,
        hasPastExperiences: false,
      }),
      true,
    );
  });

  it("does not ask when Note Balance is already complete", () => {
    assert.equal(
      needsNoteBalanceScreenshot({
        hasEmotionalNotes: true,
        noteBalanceComplete: true,
        hasPastExperiences: false,
      }),
      false,
    );
  });

  it("does not ask before Emotional Notes has been uploaded", () => {
    assert.equal(
      needsNoteBalanceScreenshot({
        hasEmotionalNotes: false,
        noteBalanceComplete: false,
        hasPastExperiences: false,
      }),
      false,
    );
  });

  it("does not ask when iEmoWave Full already supplied Past Experiences", () => {
    assert.equal(
      needsNoteBalanceScreenshot({
        hasEmotionalNotes: true,
        noteBalanceComplete: false,
        hasPastExperiences: true,
      }),
      false,
    );
  });
});

describe("visibleCouldNotExtractFields", () => {
  const missing = ["Note Balance - values", "9 Points Type summary"];

  it("hides only the Note Balance entry while the print-screen prompt is shown", () => {
    assert.deepEqual(visibleCouldNotExtractFields(missing, { promptShown: true, screenshotSaved: false }), [
      "9 Points Type summary",
    ]);
  });

  it("hides the Note Balance entry after the print screen values are saved", () => {
    assert.deepEqual(visibleCouldNotExtractFields(missing, { promptShown: false, screenshotSaved: true }), [
      "9 Points Type summary",
    ]);
  });

  it("keeps the old Note Balance warning when the new prompt is not shown", () => {
    assert.deepEqual(visibleCouldNotExtractFields(missing, { promptShown: false, screenshotSaved: false }), missing);
  });
});

describe("hasCompletePastExperiences", () => {
  it("requires 12 Code/Value pairs", () => {
    const full = Array.from({ length: 12 }, (_, i) => `${String(i + 1).padStart(2, "0")}. C=${i + 1}`).join(", ");
    assert.equal(hasCompletePastExperiences(full), true);
    assert.equal(hasCompletePastExperiences("01. C=3, 02. D=4"), false);
    assert.equal(hasCompletePastExperiences(""), false);
  });
});

describe("screenshot image helpers", () => {
  it("accepts a PNG print screen and rejects a PDF", () => {
    assert.equal(isAllowedNoteBalanceScreenshot({ type: "image/png", name: "chart.png", size: 1200 }), null);
    assert.match(
      isAllowedNoteBalanceScreenshot({ type: "application/pdf", name: "notes.pdf", size: 1200 }) ?? "",
      /print screen image/,
    );
  });

  it("reads JPEG screenshots with the matching mime type", () => {
    assert.equal(screenshotMimeType({ type: "image/jpeg", name: "chart.jpg" }), "image/jpeg");
    const uri = bufferToImageDataUri(Buffer.from("abc"), "image/jpeg");
    assert.equal(imageMimeFromDataUri(uri), "image/jpeg");
    assert.equal(imageMimeFromDataUri("data:image/png;base64,abc"), "image/png");
  });
});
