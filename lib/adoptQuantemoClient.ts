import { prisma } from "@/lib/db";
import { lookupQuantemoUser } from "@/lib/quantemo";
import { isAdoptableQuantemoCustomer, lookupRegisteredQuantemoUser, registeredCustomerName } from "@/lib/quantemoRegistered";

export type AdoptQuantemoClientResult =
  | { ok: true; assessmentId: string; created: boolean }
  | { ok: false; status: number; error: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Opens an EmoWave client for a Quantemo customer who has registered but
 * never bought an EmoWave product and was never added by hand. Linked by
 * Quantemo uuid so a later purchase or report delivery follows the same
 * path as any other linked client.
 *
 * Idempotent: selecting the same person twice returns the existing round.
 */
export async function adoptQuantemoClient(uuid: string): Promise<AdoptQuantemoClientResult> {
  if (!UUID_RE.test(uuid)) return { ok: false, status: 400, error: "A Quantemo customer id is required." };

  const user = await lookupRegisteredQuantemoUser(uuid);
  if (!user) return { ok: false, status: 404, error: "That Quantemo customer was not found." };
  if (!isAdoptableQuantemoCustomer(user)) {
    return { ok: false, status: 422, error: "That Quantemo account is not a registered customer EmoSpace can open." };
  }

  const email = user.email.trim();
  const name = registeredCustomerName(user);
  const quantemo = await lookupQuantemoUser(email);

  // Recheck inside the write so two staff selecting the same person at
  // once still land on one client. quantemoUuid is no longer unique
  // (one account can hold a family), so the lookup stays findFirst.
  return prisma.$transaction(async (tx) => {
    const linked = await tx.client.findFirst({
      where: { quantemoUuid: user.uuid, subjectProfileId: null },
      select: { id: true },
    });
    if (linked) {
      const round = await tx.assessment.findFirst({
        where: { clientId: linked.id },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (round) return { ok: true as const, assessmentId: round.id.toString(), created: false };
    }

    // A hand-added client may already carry this email without a Quantemo
    // link. Reuse that record and attach the uuid so report import can find
    // them, rather than opening a second person with the same address.
    const byEmail = await tx.assessment.findFirst({
      where: { customerEmail: { equals: email, mode: "insensitive" } },
      orderBy: { createdAt: "desc" },
      select: { id: true, clientId: true, client: { select: { id: true, quantemoUuid: true, subjectProfileId: true } } },
    });
    if (byEmail?.clientId) {
      const client = byEmail.client;
      if (client && !client.quantemoUuid && client.subjectProfileId === null) {
        await tx.client.update({ where: { id: client.id }, data: { quantemoUuid: user.uuid } });
      }
      const round = await tx.assessment.findFirst({
        where: { clientId: byEmail.clientId },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      return { ok: true as const, assessmentId: (round?.id ?? byEmail.id).toString(), created: false };
    }

    const created = await tx.assessment.create({
      data: {
        customerId: name,
        status: "ready",
        customerEmail: email,
        ageAtAssessment: quantemo?.age ?? null,
        client: {
          create: { quantemoUuid: user.uuid },
        },
      },
      select: { id: true },
    });

    return { ok: true as const, assessmentId: created.id.toString(), created: true };
  });
}
