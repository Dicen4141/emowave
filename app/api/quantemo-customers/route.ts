import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/adminAuth";
import { createOfficeCustomer, listOfficeCustomers } from "@/lib/officeCustomers";

export const runtime = "nodejs";

/**
 * Office-only "add a Quantemo customer".
 *
 * Middleware already requires an admin session for /api, and this checks
 * again: the service-role key is used inside createOfficeCustomer, and that
 * call must not be reachable just because a matcher was edited later.
 * admin and superadmin are both allowed — this does not grant either role
 * to the person being created.
 */
async function requireStaff() {
  const admin = await getAdminUser();
  if (!admin) return { admin: null, response: NextResponse.json({ error: "Not signed in." }, { status: 401 }) };
  return { admin, response: null };
}

export async function GET() {
  const { response } = await requireStaff();
  if (response) return response;
  const result = await listOfficeCustomers();
  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const { admin, response } = await requireStaff();
  if (!admin) return response ?? NextResponse.json({ error: "Not signed in." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "The form could not be read." }, { status: 400 });
  }

  const result = await createOfficeCustomer(admin.email, body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ customer: result.customer });
}
