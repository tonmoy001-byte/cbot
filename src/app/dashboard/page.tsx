import Link from "next/link";
import Shell from "@/components/Shell";
import { demoShop, setupProgress, setupSteps } from "@/lib/seed";
export default function Page() {
  const done = setupProgress();
  return <Shell title="Overview">
    <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[["Setup progress", `${done} / ${setupSteps.length}`, "Demo checklist"], ["Trial", `${demoShop.trialDaysLeft} days`, "Mock state"], ["Credits", `${demoShop.credits}`, "Demo balance, 1 credit = ৳1 planned"], ["Assistant", "Not connected", demoShop.assistantState]].map(([h, v, s]) =>
        <article key={h} className="rounded-3xl border border-line bg-card p-5"><p className="text-sm font-semibold text-muted">{h}</p><p className="mt-2 text-3xl font-black">{v}</p><p className="mt-1 text-sm text-muted">{s}</p></article>)}
    </section>
    <section className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,.8fr)]">
      <article className="rounded-3xl border border-line bg-card p-6">
        <div className="flex flex-wrap justify-between gap-2"><h2 className="text-xl font-bold">Next setup steps</h2><Link className="font-semibold text-moss" href="/dashboard/setup">Full checklist</Link></div>
        <div className="mt-4 h-3 overflow-hidden rounded-full bg-paper"><div className="h-full bg-moss" style={{ width: `${(done / setupSteps.length) * 100}%` }} /></div>
        <ul className="mt-4 space-y-2">{setupSteps.slice(0, 6).map((s) => <li key={s.id} className="flex justify-between gap-3 rounded-xl bg-paper px-3 py-2 text-sm"><span>{s.done ? "Done" : "Pending"} · {s.label}</span><span className="text-muted">{s.phase}</span></li>)}</ul>
      </article>
      <article className="rounded-3xl border border-line bg-card p-6">
        <h2 className="text-xl font-bold">Seed demo shop</h2>
        <ul className="mt-4 space-y-3">{demoShop.products.map((p) => <li key={p.sku} className="flex justify-between gap-3 text-sm"><span className="min-w-0"><b className="block truncate">{p.name}</b><span className="text-muted">{p.sku} · stock {p.stock}</span></span><b>৳{p.priceBdt.toLocaleString("en-BD")}</b></li>)}</ul>
        <p className="mt-4 text-sm leading-6 text-muted">Seed data lives in code for Phase 0. Real catalog editing is Phase 1.</p>
      </article>
    </section>
  </Shell>;
}
