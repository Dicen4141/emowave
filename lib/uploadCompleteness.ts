import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";

/**
 * Deterministic low-data check for a vendor PDF upload.
 *
 * Uses only page count, extractable text, and the fields the existing
 * extractor already produced. No model call is made here, and a file that
 * fails is not treated as a successful upload.
 *
 * Thresholds sit well below what complete reports actually yield, and they
 * also leave the known shorter Emotional Notes exports alone (those omit
 * optional category pages and currently upload successfully). A missing
 * Note Balance chart stays a per-field warning, not an incomplete-file
 * rejection — that chart is read later by the existing upload path.
 */

export type ReportTemplate = "Aquera Mind Report" | "Emotional Notes" | "iEmoWave Full";

export type ExtractedField = { label: string; text: string | null };

export type PdfUploadStats = {
  pageCount: number;
  textChars: number;
  template: ReportTemplate | null;
};

export type CompletenessAssessment = {
  complete: boolean;
  template: ReportTemplate | null;
  fieldsFound: number;
  fieldsExpected: number;
  missingParts: string[];
  reasons: string[];
  message: string;
};

type TemplateRules = {
  minPages: number;
  minTextChars: number;
  minFields: number;
  expectedFields: number;
  requiredParts: { name: string; labels: string[] }[];
};

// Complete Mind Reports sampled from vendor exports: 15 pages, ~22–24k
// characters, 30/30 fields. Complete iEmoWave Full exports: 4–5 pages,
// ~7–8k characters, 43–52 fields. Full Emotional Notes: 11 pages, ~11k
// characters, 8–9 fields. Shorter Emotional Notes exports of 6–8 pages
// with only some category pages are real vendor files and currently
// extract 2–4 fields, so that type's floor stays low.
export const TEMPLATE_RULES: Record<ReportTemplate, TemplateRules> = {
  "Aquera Mind Report": {
    minPages: 10,
    minTextChars: 8000,
    minFields: 15,
    expectedFields: 30,
    requiredParts: [
      { name: "Stress", labels: ["Stress index value", "Stress type"] },
      { name: "Public Self", labels: ["Public Self - note", "Public Self - full"] },
      { name: "Private Self", labels: ["Private Self - note", "Private Self - full"] },
      { name: "Sensory attributes", labels: ["Sensory personality mode (Base)", "Sensory - first type (Base)"] },
      {
        name: "Inner Self",
        labels: [
          "Inner Self (page 10) - desires/fears/beliefs",
          "Inner Self (page 10) - Personality Strengths/weaknesses",
          "Inner Self (page 11) - desires/fears/beliefs",
        ],
      },
    ],
  },
  "Emotional Notes": {
    minPages: 5,
    minTextChars: 2000,
    minFields: 2,
    expectedFields: 9,
    requiredParts: [{ name: "Personality / 9 Points", labels: ["Personality description", "9 Points Type summary"] }],
  },
  "iEmoWave Full": {
    minPages: 3,
    minTextChars: 2500,
    minFields: 20,
    expectedFields: 50,
    requiredParts: [
      { name: "Stress Level", labels: ["Stress Level - score"] },
      { name: "Emotional State notes", labels: ["Emotional State - Note 1", "Emotional State - Note 2"] },
      { name: "Present Character", labels: ["Present Character"] },
      { name: "Attributes or Past Experiences", labels: ["Constructive Attribute 1", "Past Experiences - Code/Value"] },
    ],
  },
};

export function detectReportTemplate(page1Text: string): ReportTemplate | null {
  if (/EmoWave\s*Full/i.test(page1Text)) return "iEmoWave Full";
  if (/Emotional Notes/i.test(page1Text)) return "Emotional Notes";
  if (/Mind\s*Report/i.test(page1Text)) return "Aquera Mind Report";
  return null;
}

export async function inspectUploadPdf(pdfBytes: Buffer | Uint8Array): Promise<PdfUploadStats> {
  const data = new Uint8Array(pdfBytes);
  const doc = await pdfjsLib.getDocument({ data }).promise;
  let textChars = 0;
  let page1 = "";
  for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
    const page = await doc.getPage(pageNo);
    const content = await page.getTextContent();
    const text = (content.items as { str?: string }[])
      .map((item) => item.str ?? "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    textChars += text.length;
    if (pageNo === 1) page1 = text;
  }
  return { pageCount: doc.numPages, textChars, template: detectReportTemplate(page1) };
}

function article(template: ReportTemplate): string {
  return /^[AEIOU]/i.test(template) ? "an" : "a";
}

function fieldFound(fields: ExtractedField[], labels: string[]): boolean {
  return labels.some((label) => {
    if (label === "Stress type") {
      return fields.some((f) => f.text && (f.label === "Stress type" || f.label.startsWith("Stress type (")));
    }
    return fields.some((f) => f.label === label && !!f.text);
  });
}

function foundCount(fields: ExtractedField[]): number {
  return fields.filter((f) => !!f.text).length;
}

export function incompleteUploadMessage(opts: {
  fileName: string;
  template: ReportTemplate | null;
  fieldsFound: number;
  fieldsExpected: number;
  missingParts: string[];
  reasons: string[];
}): string {
  const kind = opts.template ?? "this report";
  const missing = opts.missingParts.length > 0 ? ` Missing: ${opts.missingParts.join(", ")}.` : "";
  const extra = opts.reasons.length > 0 ? ` ${opts.reasons.join(" ")}` : "";
  return (
    `${opts.fileName} looks incomplete for ${kind}. ` +
    `Found ${opts.fieldsFound} of ${opts.fieldsExpected} expected fields.${missing}${extra} ` +
    `Please upload a clearer file. This file was not saved. You can re-upload a corrected file into the same round.`
  );
}

export function assessUploadCompleteness(opts: {
  fileName: string;
  stats: PdfUploadStats;
  fields: ExtractedField[] | null;
}): CompletenessAssessment {
  const template = opts.stats.template;
  if (!template) {
    return {
      complete: true,
      template: null,
      fieldsFound: opts.fields ? foundCount(opts.fields) : 0,
      fieldsExpected: opts.fields?.length ?? 0,
      missingParts: [],
      reasons: [],
      message: "",
    };
  }

  const rules = TEMPLATE_RULES[template];
  const reasons: string[] = [];
  const missingParts: string[] = [];

  if (opts.stats.pageCount < rules.minPages) {
    reasons.push(`The file has ${opts.stats.pageCount} page${opts.stats.pageCount === 1 ? "" : "s"}; ${article(template)} ${template} normally has at least ${rules.minPages}.`);
    missingParts.push("enough pages");
  }
  if (opts.stats.textChars < rules.minTextChars) {
    reasons.push(`Only ${opts.stats.textChars} characters of text could be read; ${article(template)} ${template} normally has much more.`);
    missingParts.push("readable text");
  }

  const fieldsFound = opts.fields ? foundCount(opts.fields) : 0;
  const fieldsExpected = opts.fields && opts.fields.length > 0 ? Math.max(opts.fields.length, rules.minFields) : rules.expectedFields;

  if (opts.fields) {
    if (fieldsFound < rules.minFields) {
      reasons.push(`Far fewer fields were found than a ${template} normally yields.`);
    }
    for (const part of rules.requiredParts) {
      if (!fieldFound(opts.fields, part.labels)) missingParts.push(part.name);
    }
  } else if (reasons.length > 0) {
    // Pre-extraction reject: no fields were read yet.
  }

  const uniqueMissing = [...new Set(missingParts)];
  const complete = reasons.length === 0 && uniqueMissing.length === 0 && (opts.fields === null || fieldsFound >= rules.minFields);

  return {
    complete,
    template,
    fieldsFound: opts.fields ? fieldsFound : 0,
    fieldsExpected: opts.fields ? Math.max(fieldsExpected, rules.expectedFields) : rules.expectedFields,
    missingParts: uniqueMissing,
    reasons,
    message: complete
      ? ""
      : incompleteUploadMessage({
          fileName: opts.fileName,
          template,
          fieldsFound: opts.fields ? fieldsFound : 0,
          fieldsExpected: opts.fields ? Math.max(opts.fields.length, rules.expectedFields) : rules.expectedFields,
          missingParts: uniqueMissing,
          reasons,
        }),
  };
}
