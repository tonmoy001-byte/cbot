import { NextResponse } from "next/server";
import { sessionTokenFromCookie } from "@/lib/auth";
import { requireRole, sessionUser } from "@/lib/repo";
import { prisma } from "@/lib/db";
import { readJson } from "@/lib/http-guard";
import { slugify, validateProduct } from "@/lib/catalog";
import { invalidateBrain, loadBrain } from "@/lib/brain-db";

export const dynamic = "force-dynamic";

/** Add one real product to the session workspace (ADMIN+). */
export async function POST(req: Request) {
  const user = await sessionUser(sessionTokenFromCookie(req.headers.get("cookie"))).catch(() => null);
  if (!user || !requireRole(user, "ADMIN"))
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = prisma();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const b = await readJson(req, 16_000);
  if (!b) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const input = {
    name: String(b.name ?? "").trim().slice(0, 160),
    sku: String(b.sku ?? "").trim().toUpperCase().slice(0, 40),
    category: String(b.category ?? "").trim().slice(0, 60),
    priceBdt: Math.floor(Number(b.priceBdt)),
    stock: Math.floor(Number(b.stock)),
    description: String(b.description ?? "").trim().slice(0, 1000) || undefined,
    imageUrl: String(b.imageUrl ?? "").trim() || undefined,
    aliases: String(b.aliases ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 30),
    variants: [] as { label: string; stock: number }[],
  };
  const brain = await loadBrain(user.workspaceId);
  const errors = validateProduct(brain, input);
  if (errors.length) return NextResponse.json({ error: errors.join("; ") }, { status: 400 });
  let categoryId: string | null = null;
  if (input.category) {
    const existing = await db.category.findFirst({ where: { workspaceId: user.workspaceId, name: input.category } });
    categoryId = existing?.id ?? (await db.category.create({ data: { workspaceId: user.workspaceId, name: input.category } })).id;
  }
  const product = await db.product.create({ data: {
    workspaceId: user.workspaceId, categoryId, sku: input.sku, name: input.name,
    description: input.description ?? null, priceBdt: input.priceBdt, stock: input.stock,
    variants: [] as unknown as object,
    meta: { aliases: input.aliases.length ? input.aliases : [input.name.toLowerCase()],
      category: input.category, photoLabel: input.name.slice(0, 2).toUpperCase(),
      imageUrl: input.imageUrl ?? null, slug: slugify(input.name), compareAtBdt: null } as object,
  } });
  invalidateBrain(user.workspaceId);
  return NextResponse.json({ ok: true, product: { id: product.id, sku: product.sku, name: product.name } }, { status: 201 });
}
