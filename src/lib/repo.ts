import type { Prisma } from "@prisma/client";
type CreditType = "TRIAL" | "TOPUP" | "REPLY" | "PHOTO" | "VOICE" | "INDEXING" | "REFUND";
import { prisma } from "./db";
import {
  hashPassword, hashSessionToken, newSessionToken, normalizeEmail,
  roleAtLeast, slugify, validEmail, validPassword, verifyPassword, type Role,
} from "./auth";
import { encryptSecret } from "./crypto";
import type { EngineState } from "./conversation";

/**
 * Repository layer (Phase 9). Every function is workspace-scoped: callers
 * pass the session user's membership, never a bare workspaceId from input.
 * DATABASE_URL absent => null / {mode:"demo"}; callers keep demo behaviour.
 */
// Precomputed bcrypt hash of a random string, only for login timing parity.
const DUMMY_HASH = "$2b$12$kEhH76T78oKs6Khg7.679eZPW1ss7ZPquDSxW82BEwYU.sjGfNmeq";
export type SessionUser = {
  userId: string; email: string; name: string | null;
  workspaceId: string; workspaceSlug: string; workspaceName: string; role: Role;
};

export async function registerOwner(input: { email: string; password: string; name?: string; shopName: string }) {
  const db = prisma();
  if (!db) return { mode: "not_configured" as const, error: "not_configured" };
  const email = normalizeEmail(input.email);
  if (!validEmail(email)) return { mode: "database" as const, error: "invalid_email" };
  if (!validPassword(input.password)) return { mode: "database" as const, error: "weak_password" };
  if (!input.shopName.trim()) return { mode: "database" as const, error: "shop_name_required" };
  if (await db.user.findUnique({ where: { email } })) return { mode: "database" as const, error: "email_taken" };
  const base = slugify(input.shopName);
  let slug = base;
  for (let i = 2; await db.workspace.findUnique({ where: { slug } }); i++) slug = `${base}-${i}`;
  const passwordHash = await hashPassword(input.password);
  const user = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    const u = await tx.user.create({ data: { email, name: input.name?.trim() || null, passwordHash } });
    const w = await tx.workspace.create({ data: { slug, name: input.shopName.trim() } });
    await tx.membership.create({ data: { userId: u.id, workspaceId: w.id, role: "OWNER", onDuty: true } });
    await tx.creditAccount.create({ data: { workspaceId: w.id, balance: 50, trialEndsAt: new Date(Date.now() + 7 * 86400_000) } });
    await tx.activity.create({ data: { workspaceId: w.id, type: "workspace_created", body: "Workspace created, trial 50 credits." } });
    return { user: u, workspace: w };
  });
  const session = await createSession(user.user.id).catch(() => null);
  if (!session) return { mode: "database" as const, error: "email_taken" };
  return { mode: "database" as const, session, workspaceSlug: slug };
}

export async function login(input: { email: string; password: string }) {
  const db = prisma();
  if (!db) return { mode: "not_configured" as const, error: "not_configured" };
  const user = await db.user.findUnique({ where: { email: normalizeEmail(input.email) } });
  // Same error + same bcrypt cost for unknown email (no enumeration/timing).
  const ok = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok)
    return { mode: "database" as const, error: "invalid_credentials" };
  return { mode: "database" as const, session: await createSession(user.id) };
}

async function createSession(userId: string) {
  const db = prisma()!;
  const s = newSessionToken();
  await db.session.create({ data: { userId, tokenHash: s.tokenHash, expiresAt: s.expiresAt } });
  return { token: s.token, expiresAt: s.expiresAt };
}

export async function logout(token: string | null) {
  const db = prisma();
  if (!db || !token) return;
  await db.session.updateMany({ where: { tokenHash: hashSessionToken(token) }, data: { revokedAt: new Date() } });
}

/** Resolve cookie token -> user + first workspace membership (isolation root). */
export async function sessionUser(token: string | null, workspaceSlug?: string): Promise<SessionUser | null> {
  const db = prisma();
  if (!db || !token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: { include: { memberships: { include: { workspace: true }, orderBy: { createdAt: "asc" } } } } },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date()) return null;
  // Bootstrap claim: the env-configured shop workspace (Messenger Page) is
  // created by the webhook with no members. The first/only registered user
  // claims it as OWNER; with multiple users nobody auto-claims (isolation).
  const primarySlug = process.env.CBOT_WORKSPACE_SLUG?.trim() || "cbot-shop";
  if (!session.user.memberships.some((m: { workspace: { slug: string } }) => m.workspace.slug === primarySlug)) {
    const [primary, userCount] = await Promise.all([
      db.workspace.findUnique({ where: { slug: primarySlug }, include: { memberships: true } }),
      db.user.count(),
    ]);
    if (primary && primary.memberships.length === 0 && userCount === 1) {
      await db.membership.create({ data: { userId: session.user.id, workspaceId: primary.id, role: "OWNER", onDuty: true } })
        .catch(() => null);
      return sessionUser(token, workspaceSlug);
    }
  }
  const membership = workspaceSlug
    ? session.user.memberships.find((m: { workspace: { slug: string } }) => m.workspace.slug === workspaceSlug)
    : session.user.memberships.find((m: { workspace: { slug: string } }) => m.workspace.slug === primarySlug)
      ?? session.user.memberships[0];
  if (!membership) return null; // not a member of that workspace: isolated
  return {
    userId: session.user.id, email: session.user.email, name: session.user.name,
    workspaceId: membership.workspaceId, workspaceSlug: membership.workspace.slug,
    workspaceName: membership.workspace.name, role: membership.role as Role,
  };
}

export const requireRole = (user: SessionUser | null, min: Role) =>
  user && roleAtLeast(user.role, min) ? user : null;

/**
 * Persist a Messenger conversation turn when DB is present.
 * Channel lookup by Page id; first turn for the env-configured Page creates
 * the workspace/channel (token stored encrypted if key set, else tokenRef).
 * Messages/orders/ledger are written workspace-scoped; provider ids dedupe.
 */
export async function persistMessengerTurn(input: {
  pageId: string; psid: string; customerText?: string; providerMessageId?: string;
  replyText?: string; replyCredit?: number; mode?: "ai" | "human"; handoverReason?: string;
  order?: { productName: string; qty: number; subtotal: number; delivery: number; discount: number; total: number; name: string; phone: string; address: string; zone: string };
  pageAccessToken?: string; expectedWorkspaceId?: string;
}): Promise<{ persisted: boolean; workspaceId?: string; conversationId?: string }> {
  const db = prisma();
  if (!db || !input.pageId || !input.psid) return { persisted: false };
  let channel = await db.channel.findFirst({ where: { type: "MESSENGER", externalId: input.pageId, status: "connected" } })
    ?? await db.channel.findFirst({ where: { type: "MESSENGER", externalId: input.pageId } });
  // Tenant guard: never persist into a different workspace than routed.
  if (channel && input.expectedWorkspaceId && channel.workspaceId !== input.expectedWorkspaceId)
    return { persisted: false };
  if (!channel) {
    const slug = process.env.CBOT_WORKSPACE_SLUG?.trim() || "cbot-shop";
    const workspace = await db.workspace.upsert({
      where: { slug }, update: {}, create: { slug, name: process.env.CBOT_WORKSPACE_NAME?.trim() || "cbot shop" },
    });
    await db.creditAccount.upsert({
      where: { workspaceId: workspace.id }, update: {},
      create: { workspaceId: workspace.id, balance: 50, trialEndsAt: new Date(Date.now() + 7 * 86400_000) },
    });
    channel = await db.channel.create({
      data: {
        workspaceId: workspace.id, type: "MESSENGER", externalId: input.pageId, aiEnabled: true,
        tokenEncrypted: input.pageAccessToken ? encryptSecret(input.pageAccessToken) : null,
        tokenRef: input.pageAccessToken && !encryptSecret(input.pageAccessToken) ? "env:PAGE_ACCESS_TOKEN" : null,
      },
    });
  }
  const workspaceId = channel.workspaceId;
  const customer = await db.customer.upsert({
    where: { workspaceId_externalId: { workspaceId, externalId: input.psid } },
    update: {}, create: { workspaceId, externalId: input.psid, name: `Messenger customer ${input.psid.slice(-4)}` },
  });
  const now = new Date();
  const conversation = await db.conversation.upsert({
    where: { channelId_customerId: { channelId: channel.id, customerId: customer.id } },
    update: {
      lastCustomerAt: input.customerText ? now : undefined,
      windowExpiresAt: input.customerText ? new Date(now.getTime() + 24 * 3600_000) : undefined,
      mode: input.mode === "human" ? "HUMAN" : input.mode === "ai" ? "AI" : undefined,
      handoverReason: input.handoverReason ?? undefined,
    },
    create: {
      workspaceId, channelId: channel.id, customerId: customer.id,
      lastCustomerAt: now, windowExpiresAt: new Date(now.getTime() + 24 * 3600_000),
    },
  });
  if (input.customerText) {
    await db.message.upsert({
      where: { providerMessageId: input.providerMessageId ?? `local-${conversation.id}-${now.getTime()}` },
      update: {},
      create: {
        conversationId: conversation.id, direction: "inbound", sender: "customer",
        body: input.customerText, providerMessageId: input.providerMessageId ?? null,
      },
    }).catch(() => null); // duplicate provider id: already persisted
  }
  if (input.replyText) {
    await db.message.create({
      data: {
        conversationId: conversation.id, direction: "outbound", sender: "cbot",
        body: input.replyText, creditCharged: input.replyCredit ?? 0,
      },
    });
    if ((input.replyCredit ?? 0) > 0) {
      // Non-negative guard: atomic conditional debit, never below zero.
      await debitWorkspaceCredits(workspaceId, input.replyCredit!, {
        refId: conversation.id, note: "Messenger AI reply", type: "REPLY" });
    }
  }
  if (input.order) {
    await db.order.create({
      data: {
        workspaceId, customerId: customer.id, conversationId: conversation.id, status: "DRAFT",
        items: [{ name: input.order.productName, qty: input.order.qty }],
        subtotalBdt: input.order.subtotal, deliveryBdt: input.order.delivery,
        discountBdt: input.order.discount, totalBdt: input.order.total,
        name: input.order.name, phone: input.order.phone, address: input.order.address, zone: input.order.zone,
      },
    });
  }
  return { persisted: true, workspaceId, conversationId: conversation.id };
}

/** Engine-state snapshot counts for health/debug (workspace-scoped). */
export async function workspaceCounts(workspaceId: string) {
  const db = prisma();
  if (!db) return null;
  const [conversations, orders, products, account] = await Promise.all([
    db.conversation.count({ where: { workspaceId } }),
    db.order.count({ where: { workspaceId } }),
    db.product.count({ where: { workspaceId } }),
    db.creditAccount.findUnique({ where: { workspaceId } }),
  ]);
  return { conversations, orders, products, credits: account?.balance ?? 0 };
}

export type { EngineState };

/** Pure guard shared by DB + tests: a debit may never make balance negative. */
export const canDebit = (balance: number, amount: number) =>
  Number.isInteger(amount) && amount > 0 && Number.isInteger(balance) && balance >= amount;
/**
 * Atomic DB debit: updateMany WHERE balance >= amount, so concurrent
 * debits cannot race the balance below zero. Ledger row only on success.
 * No DATABASE_URL => not_configured (demo), nothing debited or faked.
 */
export async function debitWorkspaceCredits(workspaceId: string, amount: number,
  opts: { refId?: string; note?: string; type?: CreditType } = {}) {
  const db = prisma();
  if (!db) return { ok: false, error: "not_configured" as const };
  if (!Number.isInteger(amount) || amount <= 0) return { ok: false, error: "invalid_amount" as const };
  const account = await db.creditAccount.upsert({
    where: { workspaceId }, update: {}, create: { workspaceId, balance: 50 } });
  const res = await db.creditAccount.updateMany({
    where: { id: account.id, balance: { gte: amount } },
    data: { balance: { decrement: amount } } });
  if (res.count === 0) {
    const fresh = await db.creditAccount.findUnique({ where: { id: account.id } });
    return { ok: false, error: "insufficient_credits" as const, balance: fresh?.balance ?? 0 };
  }
  const after = await db.creditAccount.findUnique({ where: { id: account.id } });
  await db.creditLedger.create({ data: { accountId: account.id, type: opts.type ?? "REPLY",
    credits: -amount, balanceAfter: after?.balance ?? 0, refId: opts.refId ?? null,
    note: opts.note ?? "Credit debit" } });
  return { ok: true, balance: after?.balance ?? 0, lowBalance: (after?.balance ?? 0) <= 20 };
}

/**
 * Meta data deletion: remove a Messenger customer's conversations/messages
 * and anonymize orders (kept for shop accounting, personal fields wiped).
 * No DB: caller clears the in-memory store instead. Returns counts only.
 */
export async function deleteCustomerData(externalId: string) {
  const db = prisma();
  if (!db) return { persisted: false, customers: 0, conversations: 0, ordersAnonymized: 0 };
  const customers = await db.customer.findMany({ where: { externalId }, select: { id: true } });
  let conversations = 0, ordersAnonymized = 0;
  for (const c of customers) {
    const convs = await db.conversation.findMany({ where: { customerId: c.id }, select: { id: true } });
    for (const conv of convs) {
      await db.message.deleteMany({ where: { conversationId: conv.id } });
      await db.order.updateMany({ where: { conversationId: conv.id },
        data: { name: null, phone: null, address: null, customerId: null, conversationId: null } })
        .then((r: { count: number }) => { ordersAnonymized += r.count; });
      await db.conversation.delete({ where: { id: conv.id } });
      conversations += 1;
    }
    await db.order.updateMany({ where: { customerId: c.id },
      data: { name: null, phone: null, address: null, customerId: null } })
      .then((r: { count: number }) => { ordersAnonymized += r.count; });
    await db.customer.delete({ where: { id: c.id } });
  }
  return { persisted: true, customers: customers.length, conversations, ordersAnonymized };
}
