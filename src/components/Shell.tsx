import Link from "next/link";
import { demoShop, navGroups } from "@/lib/seed";
export default function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="mx-auto grid min-h-screen w-full max-w-[1400px] lg:grid-cols-[260px_minmax(0,1fr)]">
    <aside className="border-b border-line p-5 lg:border-b-0 lg:border-r">
      <Link href="/" className="text-2xl font-black">cbot<span className="text-signal">.</span></Link>
      <div className="mt-4 rounded-2xl bg-card p-4 text-sm">
        <p className="font-bold">{demoShop.name}</p>
        <p className="mt-1 text-muted">{demoShop.owner} · {demoShop.role}</p>
        <p className="mt-2 inline-block rounded-full bg-paper px-2 py-1 text-xs font-semibold">Demo workspace</p>
      </div>
      <nav className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-1" aria-label="Dashboard">
        {navGroups.map((g) => <div key={g.title} className="min-w-0">
          <p className="text-sm font-bold text-muted">{g.title}</p>
          <ul className="mt-2 space-y-1">
            {g.items.map(([label, href, phase]) => <li key={label}>{href === "#" ?
              <span className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm text-muted"><span className="truncate">{label}</span><span className="shrink-0 text-[11px]">{phase}</span></span> :
              <Link className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-card" href={href}><span className="truncate">{label}</span><span className="shrink-0 text-[11px] text-muted">{phase}</span></Link>}</li>)}
          </ul>
        </div>)}
      </nav>
    </aside>
    <main className="min-w-0 p-5 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="break-words text-3xl font-black">{title}</h1><p className="mt-1 text-sm text-muted">Phase 8 platform code ready, keys later. Demo store only — nothing is connected to a real channel, payment, phone or AI provider yet.</p></div>
        <Link className="rounded-full border border-line bg-card px-4 py-2 text-sm font-semibold" href="/">Landing</Link>
      </div>
      {children}
    </main>
  </div>;
}
