"use client";
import { useState } from "react";
export default function BusinessForm() {
  const [saved, setSaved] = useState(false);
  const fields = [["Business name", "Demo Gadget House"], ["Business type", "Product shop"], ["Phone", "01XXXXXXXXX"], ["Address", "Dhaka, Bangladesh"], ["Opening hours", "10am–10pm"], ["Payment note", "Cash on delivery (demo)"]];
  return <form className="mt-6 grid gap-4 rounded-3xl border border-line bg-card p-6 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setSaved(true); }}>
    {fields.map(([label, ph]) => <label key={label} className="block text-sm font-semibold">{label}<input className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3 font-normal" placeholder={ph} /></label>)}
    <label className="block text-sm font-semibold sm:col-span-2">What do you sell?<textarea className="mt-1 min-h-28 w-full rounded-xl border border-line bg-paper px-3 py-3 font-normal" placeholder="Demo description. Real saving starts with database phase." /></label>
    <div className="sm:col-span-2"><button className="rounded-full bg-moss px-6 py-3 font-semibold text-white">Save demo profile</button>
    {saved && <p className="mt-3 text-sm text-muted" role="status">Demo only: nothing was saved to a server or database.</p>}</div>
  </form>;
}
