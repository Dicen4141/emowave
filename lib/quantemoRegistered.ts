import { createClient } from "@supabase/supabase-js";
import { prisma } from "@/lib/db";
import {
  isQuantemoTestAccount,
  isSuccessfullyRegisteredQuantemoUser,
  pendingQuantemoClients,
  quantemoDisplayName,
  type PendingQuantemoClient,
  type QuantemoDirectoryUser,
} from "@/lib/workspaceClients";

// Same Quantemo project and service-role key as lib/quantemo.ts. Server-only.
let cachedClient: ReturnType<typeof createClient> | null = null;
function quantemoClient() {
  if (cachedClient) return cachedClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.QUANTEMO_SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  cachedClient = createClient(url, key, { auth: { persistSession: false } });
  return cachedClient;
}

type QuantemoUserRow = {
  id: number;
  uuid: string | null;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  is_active: boolean | null;
};

function asDirectoryUser(row: QuantemoUserRow): QuantemoDirectoryUser | null {
  if (!row.uuid || !row.email) return null;
  return {
    id: row.id,
    uuid: row.uuid,
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    isActive: row.is_active !== false,
  };
}

/**
 * Every Quantemo profile that finished registration. public.users is written
 * only after the signup OTP (or the office create-customer form), so a row
 * here is a completed registration. Unfinished auth users never get a
 * profile and are not listed.
 */
export async function listRegisteredQuantemoUsers(): Promise<QuantemoDirectoryUser[]> {
  const client = quantemoClient();
  if (!client) return [];

  const pageSize = 1000;
  const rows: QuantemoUserRow[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await client
      .from("users")
      .select("id, uuid, email, first_name, last_name, is_active")
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as QuantemoUserRow[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }

  return rows.map(asDirectoryUser).filter((row): row is QuantemoDirectoryUser => row !== null);
}

export async function lookupRegisteredQuantemoUser(uuid: string): Promise<QuantemoDirectoryUser | null> {
  const client = quantemoClient();
  if (!client || !uuid) return null;
  const { data, error } = await client
    .from("users")
    .select("id, uuid, email, first_name, last_name, is_active")
    .eq("uuid", uuid)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return asDirectoryUser(data as QuantemoUserRow);
}

async function existingWorkspaceClients() {
  const [clients, orphanRounds] = await Promise.all([
    prisma.client.findMany({
      select: {
        quantemoUuid: true,
        assessments: { select: { customerEmail: true } },
      },
    }),
    prisma.assessment.findMany({
      where: { clientId: null, customerEmail: { not: null } },
      select: { customerEmail: true },
    }),
  ]);
  return [
    ...clients.map((client) => ({
      quantemoUuid: client.quantemoUuid,
      emails: client.assessments.map((round) => round.customerEmail).filter((email): email is string => Boolean(email)),
    })),
    ...orphanRounds.map((round) => ({
      quantemoUuid: null,
      emails: round.customerEmail ? [round.customerEmail] : [],
    })),
  ];
}

/**
 * Registered Quantemo customers who are not already in EmoSpace. The
 * directory is also returned so EmoSpace can apply the same hide rules to
 * EmoWave rows that already exist. Existing clients are recognised by linked
 * Quantemo uuid, not by email.
 */
export async function listWorkspaceQuantemoDirectory(): Promise<{
  directory: QuantemoDirectoryUser[];
  pending: PendingQuantemoClient[];
}> {
  const [directory, existing] = await Promise.all([listRegisteredQuantemoUsers(), existingWorkspaceClients()]);
  return { directory, pending: pendingQuantemoClients(directory, existing) };
}

export async function listPendingQuantemoClients(): Promise<PendingQuantemoClient[]> {
  return (await listWorkspaceQuantemoDirectory()).pending;
}

export function registeredCustomerName(user: QuantemoDirectoryUser): string {
  return quantemoDisplayName(user.firstName, user.lastName, user.email);
}

export function isAdoptableQuantemoCustomer(user: QuantemoDirectoryUser): boolean {
  return isSuccessfullyRegisteredQuantemoUser(user) && !isQuantemoTestAccount(user);
}
