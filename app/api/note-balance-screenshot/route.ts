import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { readNoteBalanceChart } from "@/lib/paraphrase";
import { saveEnhancedContent } from "@/lib/saveEnhancedContent";
import {
  bufferToImageDataUri,
  formatNoteBalanceValues,
  isAllowedNoteBalanceScreenshot,
  screenshotMimeType,
} from "@/lib/noteBalance";
import { loadNoteBalanceRoundStatus } from "@/lib/noteBalanceStatus";

export const runtime = "nodejs";

/**
 * Optional fallback when the Emotional Notes PDF only shows part of the
 * Note Balance chart. Reads the 12 note values from a print screen with the
 * same Gemini Vision step the PDF path already uses, then stores them on
 * THIS round's Journey Overview record. Never creates a new round.
 */
export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("image");
    const targetAssessmentIdRaw = formData.get("targetAssessmentId");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No print screen image uploaded." }, { status: 400 });
    }
    const fileError = isAllowedNoteBalanceScreenshot(file);
    if (fileError) {
      return NextResponse.json({ error: fileError }, { status: 400 });
    }
    if (typeof targetAssessmentIdRaw !== "string" || !targetAssessmentIdRaw) {
      return NextResponse.json(
        { error: "Open the client's round first, then upload the Note Balance print screen into that same round." },
        { status: 400 },
      );
    }

    let assessmentId: bigint;
    try {
      assessmentId = BigInt(targetAssessmentIdRaw);
    } catch {
      return NextResponse.json({ error: "targetAssessmentId must be a number." }, { status: 400 });
    }

    const assessment = await prisma.assessment.findUnique({ where: { id: assessmentId } });
    if (!assessment) {
      return NextResponse.json({ error: `No assessment with id ${targetAssessmentIdRaw}.` }, { status: 404 });
    }

    const status = await loadNoteBalanceRoundStatus(assessmentId);
    if (!status.hasEmotionalNotes) {
      return NextResponse.json(
        { error: "Upload the Emotional Notes PDF for this round before adding a Note Balance print screen." },
        { status: 422 },
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const dataUri = bufferToImageDataUri(bytes, screenshotMimeType(file));
    const values = await readNoteBalanceChart(dataUri);
    if (!values) {
      return NextResponse.json(
        {
          error: "Could not read Note Balance from that image. Please upload a clearer print screen of the full chart, with all 12 notes from C to B.",
        },
        { status: 422 },
      );
    }

    const formatted = formatNoteBalanceValues(values);
    await saveEnhancedContent(assessmentId, { "Note Balance - values": formatted }, []);

    const after = await loadNoteBalanceRoundStatus(assessmentId);
    return NextResponse.json({
      ok: true,
      assessmentId: assessmentId.toString(),
      clientName: assessment.customerId,
      values,
      formatted,
      needsNoteBalanceScreenshot: after.needsNoteBalanceScreenshot,
      noteBalanceComplete: after.noteBalanceComplete,
    });
  } catch (err) {
    console.error("Note Balance screenshot reading failed:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
