import { NextResponse } from "next/server";
import { MCP_TOOLS, handleMcp } from "@/lib/platform";
import { platformStore } from "@/lib/platform-server";
export const dynamic = "force-dynamic";
export function GET() {
  return NextResponse.json({ name: "cbot MCP (demo)", transport: "HTTP JSON-RPC POST /api/mcp", auth: "Bearer ak_test_… key required", tools: MCP_TOOLS.map((t) => t.name) });
}
export async function POST(req: Request) {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 65_536) return NextResponse.json({ error: "Body too large (max 64KB)." }, { status: 413 });
  const rpc = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const result = handleMcp(platformStore(), req.headers.get("authorization"), rpc);
  return NextResponse.json(result.body, { status: result.status });
}
