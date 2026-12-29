"use client";
import { useState } from "react";
const input = "w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
export function PayConfirm({ id, amountBdt }: { id: string; amountBdt: number }) {
  const [ref, setRef] = useState(""); const [key, setKey] = useState(""); const [msg, setMsg] = useState("");
  const confirm = async () => {
    const r = await fetch("/api/billing/paylinks", { method: "POST",
      headers: { "Content-Type": "application/json", "x-cbot-owner-key": key },
      body: JSON.stringify({ action: "confirm", id, providerRef: ref, amountBdt }) });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok && j.paid ? `Paid and activated. ${j.detail ?? ""} Refresh to see status.`
      : `Not confirmed: ${j.detail ?? j.error ?? r.status}. Nothing activated.`);
  };
  return <section className="mt-5 space-y-2">
    <h2 className="font-bold">Owner confirm (after real payment received)</h2>
    <input className={input} placeholder="Transaction ID / payment reference" value={ref} onChange={(e) => setRef(e.target.value)} />
    <input className={input} type="password" placeholder="Owner key (CBOT_OWNER_KEY)" value={key} onChange={(e) => setKey(e.target.value)} />
    <button className="rounded-full bg-moss px-4 py-2 text-sm font-bold text-white" onClick={confirm}>Confirm paid + activate</button>
    {msg && <p className="rounded-2xl bg-paper p-3 text-sm">{msg}</p>}
  </section>;
}
