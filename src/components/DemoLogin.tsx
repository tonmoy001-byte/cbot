"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * Real auth when DATABASE_URL is connected; labelled demo otherwise.
 * Mode comes from /api/auth/me — the UI never pretends demo is real.
 */
export default function DemoLogin() {
  const [mode, setMode] = useState<"loading" | "demo" | "database">("loading");
  const [tab, setTab] = useState<"login" | "register">("login");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json()).then((d) => {
      setMode(d.mode === "database" ? "database" : "demo");
      if (d.user) window.location.href = "/dashboard";
    }).catch(() => setMode("demo"));
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (mode !== "database") { setMsg("Demo mode — no database connected. Use the demo dashboard button below. Do not enter a real password."); return; }
    const f = new FormData(e.currentTarget);
    setBusy(true); setMsg("");
    const res = await fetch(tab === "register" ? "/api/auth/register" : "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: f.get("email"), password: f.get("password"), name: f.get("name"), shopName: f.get("shopName") }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { window.location.href = "/dashboard"; return; }
    setMsg(data.error === "invalid_credentials" ? "Email or password is wrong."
      : data.error === "email_taken" ? "That email already has an account. Log in instead."
      : data.error === "weak_password" ? "Password needs at least 10 characters."
      : "Could not continue. Check the fields and try again.");
  }

  return <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-5 py-10">
    <Link href="/" className="text-2xl font-black">cbot<span className="text-signal">.</span></Link>
    <h1 className="mt-8 text-3xl font-black">{mode === "database" ? (tab === "register" ? "Create your shop" : "Welcome back") : "Demo login"}</h1>
    <p className="mt-2 leading-7 text-muted">
      {mode === "loading" ? "Checking connection…"
        : mode === "database" ? "Real account, your own workspace. Password is bcrypt-hashed, session is httpOnly."
        : "No database connected yet — clearly labelled demo. Do not enter a real password here."}
    </p>
    {mode === "database" && <div className="mt-5 flex gap-2">
      {(["login", "register"] as const).map((t) => (
        <button key={t} onClick={() => setTab(t)} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === t ? "bg-ink text-white" : "border border-line"}`}>
          {t === "login" ? "Log in" : "Register shop"}
        </button>))}
    </div>}
    <form className="mt-6 space-y-4 rounded-3xl border border-line bg-card p-6" onSubmit={submit}>
      {mode === "database" && tab === "register" && <>
        <label className="block text-sm font-semibold">Shop name<input name="shopName" required className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3" placeholder="Your shop" /></label>
        <label className="block text-sm font-semibold">Your name<input name="name" className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3" autoComplete="name" /></label>
      </>}
      <label className="block text-sm font-semibold">Email<input name="email" required className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3" type="email" placeholder="you@shop.com" autoComplete="email" /></label>
      <label className="block text-sm font-semibold">Password<input name="password" required className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3" type="password" placeholder={mode === "database" ? "At least 10 characters" : "Demo only"} autoComplete={tab === "register" ? "new-password" : "current-password"} /></label>
      <button disabled={busy} className="w-full rounded-full bg-moss px-5 py-3 font-semibold text-white disabled:opacity-60">
        {busy ? "Please wait…" : mode === "database" ? (tab === "register" ? "Create workspace" : "Log in") : "Continue"}
      </button>
      {msg && <p className="text-sm text-muted" role="status">{msg}</p>}
    </form>
    {mode !== "database" && <Link className="mt-4 rounded-full bg-ink px-5 py-3 text-center font-semibold text-white" href="/dashboard">Open demo dashboard</Link>}
  </main>;
}
