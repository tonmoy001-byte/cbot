import { billingStore, paylinkStore } from "@/lib/billing-server";
import { getPaymentConfig, normalizeEngine, qrRenderData } from "@/lib/billing";
import { createBanglaQrIntent, payerView } from "@/lib/paylinks";
import { PayConfirm } from "./PayConfirm";

export const dynamic = "force-dynamic";

/** Public payer page: token is the credential, no login. Shows purpose,
 *  exact amount, 60s QR payload when payee configured (never a fake QR),
 *  and owner-confirm (owner key) which activates wallet/WhatsApp. */
export default async function PayPage({ params, searchParams }:
  { params: Promise<{ id: string }>; searchParams: Promise<{ token?: string }> }) {
  const { id } = await params;
  const { token } = await searchParams;
  const links = paylinkStore();
  const view = payerView(links, id, token ?? "");
  const card = "mx-auto mt-10 w-full max-w-lg rounded-3xl border border-line bg-card p-6";
  if (!view) return <main className={card}><h1 className="text-2xl font-black">Payment link not found</h1>
    <p className="mt-2 text-sm text-muted">This link is invalid, or the server restarted (demo store is in-memory). Ask the shop for a new link. Nothing was charged.</p></main>;
  const link = links.find((l) => l.id === id)!;
  const cfg = getPaymentConfig();
  const intent = view.payable ? createBanglaQrIntent(link,
    cfg.banglaQrPayeeName && cfg.banglaQrPayeeAccount && cfg.banglaQrAcquirerGui
      ? { merchantName: cfg.banglaQrPayeeName, merchantAccount: cfg.banglaQrPayeeAccount, acquirerGui: cfg.banglaQrAcquirerGui } : null) : null;
  const qr = intent?.ok && intent.payload ? qrRenderData(intent.payload, intent.createdAt!) : null;
  const wallet = normalizeEngine(billingStore());
  return <main className={card}>
    <p className="text-sm text-muted">{view.shopName ?? "cbot shop"}</p>
    <h1 className="mt-1 text-3xl font-black">{view.amountFormatted}</h1>
    <p className="mt-1 font-semibold">{view.purposeLabel} · {view.title}</p>
    <p className="mt-2 text-sm text-muted">{view.note}</p>
    <p className="mt-2 text-sm">Status: <b>{view.status}</b> · expires {view.expiresAt.slice(0, 10)}</p>
    {view.status === "paid" && <p className="mt-3 rounded-2xl bg-paper p-3 text-sm">
      Paid and activated. Wallet balance {wallet.credits} credits{wallet.whatsappSub ? ` · WhatsApp until ${new Date(wallet.whatsappSub.expiresAt).toISOString().slice(0,10)}` : ""}.</p>}
    {view.payable && (qr
      ? <div className="mt-4 rounded-2xl bg-paper p-3 text-sm">
          <p className="font-bold">Bangla QR payload — valid {qr.secondsLeft}s (60s limit, refresh page to regenerate)</p>
          <p className="mt-2 break-all font-mono text-xs">{qr.payload}</p>
          <p className="mt-2 text-muted">Scan with a banking app that reads this payload, or copy it. After paying, share the transaction ID with the shop.</p>
        </div>
      : <p className="mt-4 rounded-2xl bg-paper p-3 text-sm text-muted">
          QR / online payment is not connected yet (payee/provider credentials missing) — no QR is shown and nothing is marked paid.
          Pay the shop by its usual method, share the transaction ID, and the owner confirms below.</p>)}
    {view.payable && <PayConfirm id={view.id} amountBdt={view.amountBdt} />}
  </main>;
}
