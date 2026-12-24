import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { adminReportTypeName, assessUploadCompleteness, detectReportTemplate, type ExtractedField } from "./uploadCompleteness.ts";

function fields(pairs: [string, string | null][]): ExtractedField[] {
  return pairs.map(([label, text]) => ({ label, text }));
}

function mindReportFields(found: boolean): ExtractedField[] {
  const labels = [
    "Stress type (Logical stress)",
    "Stress index value",
    "Public Self - note",
    "Public Self - full",
    "Private Self - note",
    "Private Self - full",
    "L/R Brain - description",
    "L/R Brain - values",
    "Sensory - first type (Base)",
    "Sensory - second type (Next)",
    "Sensory personality mode (Base)",
    "Sensory personality mode (Next)",
    "Sensory persona (Base)",
    "Sensory persona (Next)",
    "Inner Self (page 10) - desires/fears/beliefs",
    "Inner Self (page 10) - Personality Strengths/weaknesses",
    "Inner Self (page 11) - desires/fears/beliefs",
    "Inner Self (page 11) - Self-improvement/Self-awareness",
    "Inner Self (page 11) - Benefits of mastery",
    "Frequent Emotion (Mind Report)",
    "Frequent Emotion (Mind Report) - description",
    "Core Emotion (Mind Report)",
    "Core Emotion (Mind Report) - description",
    "Vortex Energy - Row 1",
    "Vortex Energy - Row 2",
    "Vortex Energy - Row 3",
    "Vortex Energy - Row 4",
    "Vortex Energy - Row 5",
    "Vortex Energy - Row 6",
    "Vortex Energy - Row 7",
  ];
  return labels.map((label) => ({ label, text: found ? "value" : null }));
}

describe("adminReportTypeName", () => {
  it("uses the names admins already know", () => {
    assert.equal(adminReportTypeName("Aquera Mind Report"), "Mind Report");
    assert.equal(adminReportTypeName("Emotional Notes"), "Emotional Notes");
    assert.equal(adminReportTypeName("iEmoWave Full"), "iEmoWave Full");
  });
});

describe("detectReportTemplate", () => {
  it("recognises the three vendor layouts from page 1", () => {
    assert.equal(detectReportTemplate("Mind Report Name Date: Ali Alqahtania 2026-07-29"), "Aquera Mind Report");
    assert.equal(detectReportTemplate("Ali Alqahtania 2026-07-29 Emotional Notes"), "Emotional Notes");
    assert.equal(detectReportTemplate("iEmoWave Full Name: Ali Alqahtania Date: 03-Aug-2026"), "iEmoWave Full");
    assert.equal(detectReportTemplate("EmoWave Full Name: Moses"), "iEmoWave Full");
  });
});

describe("assessUploadCompleteness", () => {
  it("accepts a complete Mind Report yield", () => {
    const result = assessUploadCompleteness({
      fileName: "mind.pdf",
      stats: { pageCount: 15, textChars: 23000, template: "Aquera Mind Report" },
      fields: mindReportFields(true),
    });
    assert.equal(result.complete, true);
    assert.equal(result.fieldsFound, 30);
  });

  it("rejects a Mind Report with no extracted facts", () => {
    const result = assessUploadCompleteness({
      fileName: "macson-mind.pdf",
      stats: { pageCount: 15, textChars: 23000, template: "Aquera Mind Report" },
      fields: mindReportFields(false),
    });
    assert.equal(result.complete, false);
    assert.equal(result.fieldsFound, 0);
    assert.equal(
      result.message,
      "Mind Report incomplete — please upload a clearer file. The corrected file goes into the same round.",
    );
    assert.doesNotMatch(result.message, /0 of 30|not saved|enough pages|readable text|Missing:/i);
  });

  it("rejects a cover-only Mind Report before any fields are read", () => {
    const result = assessUploadCompleteness({
      fileName: "cover.pdf",
      stats: { pageCount: 1, textChars: 48, template: "Aquera Mind Report" },
      fields: null,
    });
    assert.equal(result.complete, false);
    assert.ok(result.missingParts.includes("enough pages"));
    assert.ok(result.missingParts.includes("readable text"));
    assert.equal(
      result.message,
      "Mind Report incomplete — please upload a clearer file. The corrected file goes into the same round.",
    );
  });

  it("accepts a shorter Emotional Notes export that still has the core sections", () => {
    const result = assessUploadCompleteness({
      fileName: "notes-short.pdf",
      stats: { pageCount: 6, textChars: 4177, template: "Emotional Notes" },
      fields: fields([
        ["Personality description", "text"],
        ["Note Balance - values", null],
        ["9 Points Type summary", "text"],
        ["Personality - trait scores", null],
        ["Mirrored Perception - trait scores", null],
        ["Emotional - trait scores", null],
        ["Impulsive - trait scores", null],
        ["Rational - trait scores", null],
        ["Social - trait scores", null],
      ]),
    });
    assert.equal(result.complete, true);
  });

  it("does not treat a missing Note Balance chart as an incomplete file", () => {
    const result = assessUploadCompleteness({
      fileName: "notes.pdf",
      stats: { pageCount: 11, textChars: 10992, template: "Emotional Notes" },
      fields: fields([
        ["Personality description", "text"],
        ["Note Balance - values", null],
        ["9 Points Type summary", "text"],
        ["Personality - trait scores", "1 C - x"],
        ["Mirrored Perception - trait scores", "1 C - x"],
        ["Emotional - trait scores", "1 C - x"],
        ["Impulsive - trait scores", "1 C - x"],
        ["Rational - trait scores", "1 C - x"],
        ["Social - trait scores", "1 C - x"],
      ]),
    });
    assert.equal(result.complete, true);
    assert.equal(result.fieldsFound, 8);
  });

  it("accepts a 4-page iEmoWave Full export that still yields the core sections", () => {
    const labels: [string, string | null][] = [
      ["Stress Level - score", "6.00"],
      ["Stress Level - description", "text"],
      ["Empowering Emotion", "JOY"],
      ["Dis-empowering Emotion", "FEAR"],
      ["Emotional State - Note 1", "E"],
      ["Emotional State - Note 1 reaction", "text"],
      ["Emotional State - Note 2", "A"],
      ["Emotional State - Note 2 reaction", "text"],
      ["Frequent Emotion", "C: x"],
      ["Frequent Emotion - description", null],
      ["Core Emotion", "D: x"],
      ["Core Emotion - description", "text"],
      ["Sensory Attributes - BASE", "text"],
      ["Sensory Attributes - NEXT", "text"],
      ["Brain Activities", "Left=1, Right=2"],
      ["Present Character", "text"],
      ["Present Character - trait", "text"],
      ["Present Character - summary", "text"],
      ["Real Intention", "text"],
      ["Real Intention - trait", null],
      ["Real Intention - summary", "text"],
      ["Leadership Dynamic: 1", "High"],
      ["Constructive Attribute 1", "Hardworking"],
      ["Past Experiences - Code/Value", "C=3"],
    ];
    const result = assessUploadCompleteness({
      fileName: "full.pdf",
      stats: { pageCount: 4, textChars: 6927, template: "iEmoWave Full" },
      fields: fields(labels),
    });
    assert.equal(result.complete, true);
    assert.ok(result.fieldsFound >= 20);
  });

  it("rejects an iEmoWave file that is missing required sections", () => {
    const result = assessUploadCompleteness({
      fileName: "full-thin.pdf",
      stats: { pageCount: 4, textChars: 6927, template: "iEmoWave Full" },
      fields: fields([
        ["Stress Level - score", null],
        ["Emotional State - Note 1", null],
        ["Emotional State - Note 2", null],
        ["Present Character", null],
        ["Constructive Attribute 1", null],
        ["Past Experiences - Code/Value", null],
      ]),
    });
    assert.equal(result.complete, false);
    assert.ok(result.missingParts.includes("Stress Level"));
    assert.ok(result.missingParts.includes("Present Character"));
  });
});

describe("no AI on the completeness path", () => {
  it("does not import Gemini, paraphrase, or other model helpers", () => {
    const src = readFileSync(new URL("./uploadCompleteness.ts", import.meta.url), "utf8");
    assert.equal(/gemini|paraphrase|generateContent|readNoteBalanceChart|generateTraitPhrase/i.test(src), false);
  });
});
