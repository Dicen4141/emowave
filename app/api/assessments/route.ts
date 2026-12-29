import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminUser } from "@/lib/adminAuth";
import { isPlausibleClientEmail, normalizeClientEmail } from "@/lib/clientEmail";
import { lookupQuantemoUser } from "@/lib/quantemo";
import { listWorkspaceQuantemoDirectory } from "@/lib/quantemoRegistered";
import type { QuantemoDirectoryUser } from "@/lib/workspaceClients";

export const runtime = "nodejs";

// Lists saved assessments so the UI can offer a "pick one to generate a PDF
// for" list, without ever generating anything automatically.
export async function GET() {
  const assessments = await prisma.assessment.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { facts: true } }, client: { select: { quantemoUuid: true } } },
  });

  // Registered Quantemo customers who are not in EmoWave yet. Facts and
  // Reports ignore the extra fields; EmoSpace uses them so staff can pick
  // someone who signed up but never bought, without adding them by hand.
  // A Quantemo outage must not hide the EmoWave clients already on file.
  let pendingQuantemoClients: Awaited<ReturnType<typeof listWorkspaceQuantemoDirectory>>["pending"] = [];
  let quantemoDirectory: QuantemoDirectoryUser[] = [];
  try {
    const listed = await listWorkspaceQuantemoDirectory();
    pendingQuantemoClients = listed.pending;
    quantemoDirectory = listed.directory;
  } catch (err) {
    console.error("Listing registered Quantemo customers failed:", err);
  }

  return NextResponse.json({
    assessments: assessments.map((a) => ({
      id: a.id.toString(),
      // Lets the UI group a client's rounds together and number them (v1,
      // v2, ...) instead of every round appearing as an unrelated flat row —
      // null for the rare unlinked/legacy assessment, which the UI treats as
      // its own single-round group.
      clientId: a.clientId?.toString() ?? null,
      customerId: a.customerId,
      customerEmail: a.customerEmail,
      quantemoUuid: a.client?.quantemoUuid ?? null,
      status: a.status,
      factCount: a._count.facts,
      createdAt: a.createdAt,
    })),
    pendingQuantemoClients,
    quantemoDirectory,
  });
}

/**
 * Creates an empty client by name, so one can be set up before any PDF
 * arrives. Uploading a report still creates a client on its own (see
 * app/api/extract-facts/route.ts) — this exists so that isn't the *only* way,
 * which is what made a failed name-read silently leave a client named after
 * the file behind.
 *
 * Superadmin-only, matching the identical rule extract-facts already applies
 * to adding a brand-new client — otherwise this route would be a way around it.
 */
export async function POST(req: Request) {
  try {
    const adminUser = await getAdminUser();
    if (adminUser?.role !== "superadmin") {
      return NextResponse.json({ error: "Only a superadmin can add a new client." }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const email = normalizeClientEmail(body?.email);
    if (!name) return NextResponse.json({ error: "A client needs a name." }, { status: 400 });
    if (email && !isPlausibleClientEmail(email)) {
      return NextResponse.json({ error: "Enter a valid email address, or leave it blank." }, { status: 400 });
    }

    // Matched case-insensitively on the same field extract-facts matches on,
    // so creating "jane doe" here and later uploading a PDF that reads
    // "Jane Doe" lands in this record rather than forking a second one.
    const existing = await prisma.assessment.findFirst({
      where: { customerId: { equals: name, mode: "insensitive" } },
      orderBy: { id: "desc" },
    });
    if (existing) {
      // 409 with the id, so the UI can just select the client they meant
      // instead of making them go find it in the list.
      return NextResponse.json(
        { error: `${existing.customerId} already exists.`, assessmentId: existing.id.toString() },
        { status: 409 },
      );
    }

    // Email is optional contact / report-recipient information. Staff often
    // enter an agent's mailbox for many different people, so a missing
    // Quantemo row is not an error and a reused address must never attach
    // this new person to someone else's Client.
    const quantemo = email ? await lookupQuantemoUser(email) : null;
    const quantemoName = [quantemo?.firstName, quantemo?.lastName].filter(Boolean).join(" ").trim();
    const emailBelongsToThisName =
      Boolean(quantemo) && quantemoName.length > 0 && quantemoName.toLowerCase() === name.toLowerCase();

    // Always open a new Client, even when this Quantemo uuid is already on
    // another person. Reusing the existing Client would merge two people who
    // share an agent's mailbox. The uuid is still stored when Quantemo knows
    // the address, so Record report / Send to Quantemo can deliver to that
    // account — including an agent receiving the report on the client's behalf.
    const client = await prisma.client.create({
      data: { quantemoUuid: quantemo?.uuid ?? null },
    });

    const created = await prisma.assessment.create({
      data: {
        customerId: name,
        status: "ready",
        clientId: client.id,
        customerEmail: email,
        // Snapshotted per round: Quantemo's users.age moves with every
        // birthday, but this round's report must keep saying what it said.
        // Only copy the Quantemo age when the email looks like this person's
        // own account — an agent's age must not freeze onto the client.
        ageAtAssessment: emailBelongsToThisName ? (quantemo?.age ?? null) : null,
      },
    });
    return NextResponse.json({ ok: true, assessmentId: created.id.toString() }, { status: 201 });
  } catch (err) {
    console.error("Client create failed:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}
