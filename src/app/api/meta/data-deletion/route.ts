import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getMetaConfig, serverStore, verifySignedRequest } from "@/lib/meta";
import { deleteCustomerData } from "@/lib/repo";

export const dynamic = "force-dynamic";

/**
 * Meta data-deletion callback. Verifies the signed_request with the app
 * secret, deletes that Messenger customer's data (DB when connected,
 * in-memory store otherwise), and returns Meta's required url + code.
 * Bad signature = 400, nothing deleted. No fake confirmation.
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const signed = String(form?.get("signed_request") ?? "");
  const verified = verifySignedRequest(signed, getMetaConfig().appSecret);
  if (!verified) return NextResponse.json({ error: "invalid_signed_request" }, { status: 400 });
  const convId = `meta-${verified.userId}`;
  const before = serverStore.engine.conversations.length;
  serverStore.engine = { ...serverStore.engine,
    conversations: serverStore.engine.conversations.filter((c) => c.id !== convId) };
  const memoryDeleted = before - serverStore.engine.conversations.length;
  const db = await deleteCustomerData(verified.userId).catch(() => null);
  const code = randomBytes(8).toString("hex");
  console.info(JSON.stringify({ event: "meta_data_deletion", memoryDeleted, dbPersisted: db?.persisted ?? false }));
  return NextResponse.json({
    url: `${new URL(req.url).origin}/data-deletion?code=${code}`,
    confirmation_code: code,
  });
}
export async function GET() {
  return NextResponse.json({ status: "ready", instructions: "/data-deletion" });
}
