import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "./db";
import { SESSION_COOKIE } from "./auth";
import { sessionUser, type SessionUser } from "./repo";

/** Dashboard auth root: verified DB session, workspace-scoped. No demo user. */
export async function requireDashboardUser(): Promise<SessionUser> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
  const user = await sessionUser(token).catch(() => null);
  if (!user) redirect("/login");
  return user;
}


export type OrderRow = { id: string; status: string; items: unknown; subtotalBdt: number; deliveryBdt: number;
  discountBdt: number; totalBdt: number; name: string | null; phone: string | null; address: string | null;
  zone: string | null; riskScore: number; riskLabel: string; createdAt: Date };
export type MessageRow = { id: string; direction: string; body: string | null; transcript: string | null; type: string; createdAt: Date };
export type ConversationRow = { id: string; mode: string; handoverReason: string | null; updatedAt: Date;
  customer: { name: string | null }; channel: { type: string }; messages: MessageRow[] };
export type ProductRow = { id: string; sku: string; name: string; priceBdt: number; stock: number; active: boolean;
  category: { name: string } | null };
export type LedgerRow = { id: string; note: string | null; type: string; credits: number; balanceAfter: number; createdAt: Date };
export type DashboardData = {
  orders: OrderRow[]; conversations: ConversationRow[]; products: ProductRow[]; customers: number;
  account: { balance: number; trialEndsAt: Date | null; ledger: LedgerRow[] } | null;
  channels: { id: string; type: string; externalId: string; aiEnabled: boolean; waitSeconds: number;
    displayName: string | null; status: string; connectedAt: Date | null }[];
  notifications: { id: string; body: string; type: string; doneAt: Date | null; createdAt: Date }[];
  announcements: { id: string; title: string; body: string; kind: string }[];
  activity: { id: string; body: string; type: string; createdAt: Date }[];
  leads: unknown[]; bookings: unknown[];
};

export async function dashboardSummary(user: SessionUser): Promise<DashboardData | null> {
  const db = prisma();
  if (!db) return null;
  const workspaceId = user.workspaceId;
  const [orders, conversations, products, customers, account, channels, notifications, announcements, activity, leads, bookings] =
    await Promise.all([
      db.order.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 50 }),
      db.conversation.findMany({ where: { workspaceId }, orderBy: { updatedAt: "desc" }, take: 50,
        select: { id: true, mode: true, handoverReason: true, updatedAt: true,
          customer: { select: { name: true } }, channel: { select: { type: true } },
          messages: { orderBy: { createdAt: "desc" }, take: 20,
            select: { id: true, direction: true, body: true, transcript: true, type: true, createdAt: true } } } }),
      db.product.findMany({ where: { workspaceId }, orderBy: { name: "asc" }, take: 500, select: { id: true, sku: true, name: true, priceBdt: true, stock: true, active: true, category: { select: { name: true } } } }),
      db.customer.count({ where: { workspaceId } }),
      db.creditAccount.findUnique({ where: { workspaceId }, include: { ledger: { orderBy: { createdAt: "desc" }, take: 50 } } }),
      db.channel.findMany({ where: { workspaceId } }),
      db.notification.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 50 }),
      db.announcement.findMany({ where: { workspaceId, active: true }, orderBy: { createdAt: "desc" }, take: 20 }),
      db.activity.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 50 }),
      db.lead.findMany({ where: { workspaceId }, orderBy: { id: "desc" }, take: 50 }),
      db.booking.findMany({ where: { workspaceId }, orderBy: { id: "desc" }, take: 50 }),
    ]);
  for (const c of conversations) c.messages.reverse();
  return { orders, conversations, products, customers, account, channels, notifications, announcements, activity, leads, bookings } as DashboardData;
}

export const bdtFmt = (n: number) => `৳${n.toLocaleString("en-BD")}`;
export const when = (d: Date | string | null | undefined) =>
  d ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" }).format(new Date(d)) : "—";
