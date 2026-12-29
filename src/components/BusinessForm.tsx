"use client";
import { useEffect, useState } from "react";

type Profile = { type?: string; phone?: string; address?: string; hours?: string; paymentNote?: string; description?: string };

export default function BusinessForm() {
  const [name, setName] = useState("");
  const [profile, setProfile] = useState<Profile>({});
  const [msg, setMsg] = useState("Loading your saved profile…");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/dashboard/business").then((r) => r.json()).then((d) => {
      setName(d.workspaceName ?? ""); setProfile(d.profile ?? {}); setMsg("");
    }).catch(() => setMsg("Could not load profile."));
  }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setMsg("");
    const res = await fetch("/api/dashboard/business", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(f.entries())),
    });
    setBusy(false);
    setMsg(res.ok ? "Saved to your workspace." : "Could not save. Admin access is required.");
  }
  const input = "mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3 font-normal";
  const fields: [string, string, string][] = [
    ["Business name", "name", name], ["Business type", "type", profile.type ?? ""],
    ["Phone", "phone", profile.phone ?? ""], ["Address", "address", profile.address ?? ""],
    ["Opening hours", "hours", profile.hours ?? ""], ["Payment note", "paymentNote", profile.paymentNote ?? ""],
  ];
  return <form key={name + JSON.stringify(profile)} className="mt-6 grid gap-4 rounded-3xl border border-line bg-card p-6 sm:grid-cols-2" onSubmit={submit}>
    {fields.map(([label, field, value]) => (
      <label key={field} className="block text-sm font-semibold">{label}
        <input name={field} defaultValue={value} className={input} /></label>
    ))}
    <label className="block text-sm font-semibold sm:col-span-2">What do you sell?
      <textarea name="description" defaultValue={profile.description ?? ""} className={`${input} min-h-28`} /></label>
    <div className="sm:col-span-2">
      <button disabled={busy} className="rounded-full bg-moss px-6 py-3 font-semibold text-white disabled:opacity-60">
        {busy ? "Saving…" : "Save profile"}</button>
      {msg && <p className="mt-3 text-sm text-muted" role="status">{msg}</p>}
    </div>
  </form>;
}
