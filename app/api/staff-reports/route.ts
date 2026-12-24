import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/adminAuth";
import { listStaffReportProducts, recordStaffReport } from "@/lib/staffReportOrder";
import { createLiveStaffReportStore, lookupStaffQuantemoUserId } from "@/lib/staffReportOrderStore";

export const runtime = "nodejs";

async function requireStaff() {
  const admin = await getAdminUser();
  if (!admin) return { admin: null, response: NextResponse.json({ error: "Not signed in." }, { status: 401 }) };
  return { admin, response: null };
}

/** Catalogue + live Quantemo prices for the Record report window. */
export async function GET() {
  const { response } = await requireStaff();
  if (response) return response;
  try {
    const products = await listStaffReportProducts(createLiveStaffReportStore());
    return NextResponse.json({ products });
  } catch (err) {
    console.error("Staff report catalogue failed:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: `Could not load report prices: ${message}` }, { status: 502 });
  }
}

/**
 * Record a report purchase for an existing round. Admin and superadmin may
 * both do this — the same people who can open the Clients page. The Shop
 * purchase path and Send to Quantemo are not called from here.
 */
export async function POST(req: Request) {
  const { admin, response } = await requireStaff();
  if (!admin) return response ?? NextResponse.json({ error: "Not signed in." }, { status: 401 });

  let body: { assessmentId?: unknown; sku?: unknown; requestId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "The recording request could not be read." }, { status: 400 });
  }

  const assessmentId = typeof body.assessmentId === "string" ? body.assessmentId : "";
  const sku = typeof body.sku === "string" ? body.sku : "";
  const requestId = typeof body.requestId === "string" ? body.requestId : "";
  if (!assessmentId) return NextResponse.json({ error: "`assessmentId` is required." }, { status: 400 });

  try {
    const staffUserId = await lookupStaffQuantemoUserId(admin.email);
    const result = await recordStaffReport(createLiveStaffReportStore(), {
      assessmentId,
      sku,
      requestId,
      staffUserId,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result);
  } catch (err) {
    console.error("Staff report recording failed:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      {
        error: `Recording the report did not finish: ${message} Click Record report again — it will continue from where it stopped and will not create a second order.`,
      },
      { status: 502 },
    );
  }
}
