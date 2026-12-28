"use client";
import Link from "next/link";
import { useState } from "react";
export default function DemoLogin() {
  const [msg, setMsg] = useState("");
  return <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-5 py-10">
    <Link href="/" className="text-2xl font-black">cbot<span className="text-signal">.</span></Link>
    <h1 className="mt-8 text-3xl font-black">Demo login</h1>
    <p className="mt-2 leading-7 text-muted">Phase 0 uses a clearly labelled local demo session. Real auth comes with the database phase. Do not enter a real password here.</p>
    <form className="mt-6 space-y-4 rounded-3xl border border-line bg-card p-6" onSubmit={(e) => { e.preventDefault(); setMsg("Demo session only. Use the button below to open the dashboard."); }}>
      <label className="block text-sm font-semibold">Email<input className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3" type="email" placeholder="demo@example.com" autoComplete="off" /></label>
      <label className="block text-sm font-semibold">Password<input className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3" type="password" placeholder="Demo only" autoComplete="off" /></label>
      <button className="w-full rounded-full bg-moss px-5 py-3 font-semibold text-white">Continue</button>
      {msg && <p className="text-sm text-muted" role="status">{msg}</p>}
    </form>
    <Link className="mt-4 rounded-full bg-ink px-5 py-3 text-center font-semibold text-black" href="/dashboard">Open demo dashboard</Link>
  </main>;
}
