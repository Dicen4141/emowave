import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/adminAuth";
import { adoptQuantemoClient } from "@/lib/adoptQuantemoClient";

export const runtime = "nodejs";

/**
 * Opens an EmoSpace record for a Quantemo customer staff just picked from
 * the Client dropdown. Any signed-in admin can do this: the person already
 * registered on Quantemo, so this is selecting them, not the manual
 * "+ New client" path (which stays superadmin-only).
 *
 * Middleware already requires an admin session for /api; this checks again
 * because the handler writes a Client row.
 */
export async function POST(req: Request) {
  const adminUser = await getAdminUser();
  if (!adminUser) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const body = await req.json().catch(() => null);
  const uuid = typeof body?.quantemoUuid === "string" ? body.quantemoUuid.trim() : "";
  if (!uuid) return NextResponse.json({ error: "A Quantemo customer id is required." }, { status: 400 });

  try {
    const result = await adoptQuantemoClient(uuid);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true, assessmentId: result.assessmentId, created: result.created });
  } catch (err) {
    console.error("Adopting a Quantemo client failed:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}
