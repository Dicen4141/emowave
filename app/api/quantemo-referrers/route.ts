import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/adminAuth";
import { listQuantemoReferrers } from "@/lib/officeCustomers";

export const runtime = "nodejs";

/**
 * Staff-only list of Quantemo coaches, masters and grandmasters for the
 * Add customer "Referred by" dropdown. Middleware already requires an admin
 * session for /api; this checks again so a later matcher edit cannot expose
 * the list. Referral codes are not returned — create looks those up from
 * the chosen user id.
 */
export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const result = await listQuantemoReferrers();
  if ("ok" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}
