import { prisma } from "./db";
import {
  EMOTIONAL_NOTES_SOURCE,
  NOTE_BALANCE_LABEL,
  PAST_EXPERIENCES_LABEL,
  hasCompletePastExperiences,
  needsNoteBalanceScreenshot,
  noteBalanceValuesFromStored,
} from "./noteBalance";

export type NoteBalanceRoundStatus = {
  hasEmotionalNotes: boolean;
  noteBalanceComplete: boolean;
  hasPastExperiences: boolean;
  needsNoteBalanceScreenshot: boolean;
};

/**
 * Round-level check used after a PDF upload and when EmoSpace opens Add
 * source. Reads the same Journey Overview store the report renderer uses.
 */
export async function loadNoteBalanceRoundStatus(assessmentId: bigint): Promise<NoteBalanceRoundStatus> {
  const [facts, journey] = await Promise.all([
    prisma.reportFact.findMany({
      where: { assessmentId },
      select: { sourceReport: true, label: true, value: true },
    }),
    prisma.journeyOverviewContent.findUnique({
      where: { assessmentId },
      select: { noteBalanceValues: true },
    }),
  ]);

  const hasEmotionalNotes = facts.some((f) => f.sourceReport === EMOTIONAL_NOTES_SOURCE);
  const factValue = facts.find((f) => f.label === NOTE_BALANCE_LABEL)?.value;
  const pastValue = facts.find((f) => f.label === PAST_EXPERIENCES_LABEL)?.value;
  const values = noteBalanceValuesFromStored({
    stored: journey?.noteBalanceValues,
    factValue: typeof factValue === "string" ? factValue : null,
  });
  const noteBalanceComplete = values !== null;
  const hasPastExperiences = hasCompletePastExperiences(typeof pastValue === "string" ? pastValue : null);

  return {
    hasEmotionalNotes,
    noteBalanceComplete,
    hasPastExperiences,
    needsNoteBalanceScreenshot: needsNoteBalanceScreenshot({
      hasEmotionalNotes,
      noteBalanceComplete,
      hasPastExperiences,
    }),
  };
}
