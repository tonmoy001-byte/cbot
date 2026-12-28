import { NextResponse } from "next/server";
import { handleApi } from "@/lib/platform";
import { platformStore } from "@/lib/platform-server";
export const dynamic = "force-dynamic";
async function run(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (path.join("/") === "openapi.json") return NextResponse.json({ error: "Use /api/v1/openapi.json" }, { status: 404 });
  let body: Record<string, unknown> = {};
  if (req.method !== "GET") {
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > 65_536) return NextResponse.json({ error: "Body too large (max 64KB)." }, { status: 413 });
    body = (await req.json().catch(() => null)) as Record<string, unknown> | null ?? {};
    if (typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "JSON object body required." }, { status: 400 });
  }
  const result = handleApi(platformStore(), req.method, path, new URL(req.url).searchParams,
    { authorization: req.headers.get("authorization"), idempotencyKey: req.headers.get("idempotency-key") }, body);
  return NextResponse.json(result.body, { status: result.status, headers: result.headers });
}
export const GET = run; export const POST = run;
