import { NextResponse } from "next/server";
import { sessionTokenFromCookie, type Role } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";
import { loadBrain, saveBrain } from "@/lib/brain-db";
import { readJson } from "@/lib/http-guard";

export const dynamic = "force-dynamic";

async function authed(req: Request, min: Role) {
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
  return requireRole(user, min) ? user : null;
}

/** Tenant brain read (VIEWER+) / write (ADMIN+). Workspace from session only. */
export async function GET(req: Request) {
  const user = await authed(req, "VIEWER");
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ brain: await loadBrain(user.workspaceId) });
}

export async function PUT(req: Request) {
  const user = await authed(req, "ADMIN");
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await readJson(req, 512_000);
  if (!body) return NextResponse.json({ error: "Invalid or oversized JSON body." }, { status: 400 });
  const r = await saveBrain(user.workspaceId, body.brain ?? body);
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ ok: true, brain: r.brain });
}
