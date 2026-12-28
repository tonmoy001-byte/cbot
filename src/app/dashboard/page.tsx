import Link from "next/link";
import Shell from "@/components/Shell";
import Icon from "@/components/icons";
import { demoShop, setupProgress, setupSteps } from "@/lib/seed";

const stepHref: Record<string, string> = {
  account: "/login", workspace: "/dashboard/business", business: "/dashboard/business", catalog: "/dashboard/products",
  knowledge: "/dashboard/knowledge", delivery: "/dashboard/delivery", offers: "/dashboard/delivery",
  agent: "/dashboard/agent-desk", test: "/dashboard/inbox", channel: "/dashboard/channels",
  credits: "/dashboard/billing", live: "/dashboard/setup",
};

function Spark({ points }: { points: number[] }) {
  const max = Math.max(...points), min = Math.min(...points);
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"}${(i / (points.length - 1)) * 72},${22 - ((p - min) / Math.max(1, max - min)) * 18}`).join(" ");
  return <svg viewBox="0 0 72 24" className="h-6 w-[72px]" aria-hidden="true"><path d={d} fill="none" stroke="var(--moss)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

const conversations = [
  { name: "Rahim", initial: "R", text: "Assalamu alaikum, earbuds dam koto?", meta: "Messenger · 1 min ago", state: "AI replying", tone: "bg-tint text-moss" },
  { name: "Fatema", initial: "F", text: "iPhone price koto?", meta: "Messenger · 1 hr ago", state: "Needs you", tone: "bg-tint-warm text-signal" },
  { name: "Karim", initial: "K", text: "delivery time koto?", meta: "Messenger · 2 hr ago", state: "Done", tone: "bg-paper text-muted" },
];
const activity = [
  ["Saved reply sent, 0 credit", "Karim · delivery question"],
  ["Handover to human", "Fatema · product not in catalog"],
  ["Message received, batching 15s", "Rahim · earbuds price"],
];
const productIcon = ["headphones", "charger", "stand"];

export default function Page() {
  const done = setupProgress();
  const kpis = [
    { label: "Setup progress", value: `${done} / ${setupSteps.length}`, sub: "steps complete", spark: [1, 1, 2, 2, 2, 2] },
    { label: "Trial left", value: `${demoShop.trialDaysLeft} days`, sub: "demo trial", spark: [7, 7, 7, 7, 7, 7] },
    { label: "Credits", value: `${demoShop.credits}`, sub: "1 credit = ৳1 planned", spark: [50, 50, 49, 50, 50, 50] },
    { label: "Assistant", value: "Not connected", sub: "connect a Page to go live", spark: [0, 0, 0, 0, 0, 0] },
  ];
  return <Shell title="Overview">
    <section className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Key numbers, demo data">
      {kpis.map((k) => (
        <article key={k.label} className="rounded-2xl border border-line bg-card p-5 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-medium text-muted">{k.label}</p>
            <Spark points={k.spark} />
          </div>
          <p className="tabular mt-1 break-words text-[22px] font-extrabold leading-none tracking-tight sm:text-[28px]">{k.value}</p>
          <p className="mt-2 text-[13px] text-muted">{k.sub} <span className="text-muted">· demo</span></p>
        </article>
      ))}
    </section>

    <section className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <article className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">Conversation to order</h2>
          <Link href="/dashboard/inbox" className="flex items-center gap-1.5 text-sm font-semibold text-moss">Open inbox <Icon name="arrow" className="h-4 w-4" /></Link>
        </div>
        <p className="pt-1 text-sm text-muted">How cbot answers, from your catalog only. Demo conversation.</p>
        <div className="mt-4 space-y-2.5 rounded-2xl border border-line bg-card p-4 shadow-card text-[15px] leading-6">
          <p className="max-w-[82%] rounded-2xl rounded-bl-md bg-paper px-3.5 py-2.5">Earbuds tar dam koto? Dhaka delivery?</p>
          <p className="ml-auto max-w-[86%] rounded-2xl rounded-br-md bg-moss px-3.5 py-2.5 text-white">আমি cbot AI সহকারী। Wireless earbuds ৳1,450, stock আছে 18টি। Dhaka delivery ৳60, মোট ৳1,510।</p>
          <p className="max-w-[82%] rounded-2xl rounded-bl-md bg-paper px-3.5 py-2.5">Order korte chai</p>
          <div className="ml-auto flex max-w-[86%] items-center gap-3 rounded-2xl rounded-br-md border border-line bg-tint px-3.5 py-3 text-ink">
            <Icon name="package" className="h-5 w-5 shrink-0 text-moss" />
            <span className="text-sm leading-5"><b className="block">Order ready to confirm</b>Total checked in code, ৳1,510, COD</span>
          </div>
        </div>
        <ul className="divide-y divide-line py-2">
          {conversations.map((c) => (
            <li key={c.name}>
              <Link href="/dashboard/inbox" className="flex items-center gap-3 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-tint text-sm font-bold text-moss">{c.initial}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{c.name} <span className="font-normal text-muted">· demo customer</span></span>
                  <span className="block truncate text-sm text-muted">{c.text}</span>
                </span>
                <span className="hidden shrink-0 text-xs text-muted sm:block">{c.meta}</span>
                <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${c.tone}`}>{c.state}</span>
              </Link>
            </li>
          ))}
        </ul>
      </article>

      <article className="rounded-2xl border border-line bg-card p-5 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">Finish setup</h2>
          <Link href="/dashboard/setup" className="text-sm font-semibold text-moss">Full checklist</Link>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-paper" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={setupSteps.length} aria-label="Setup progress">
            <div className="h-full rounded-full bg-moss" style={{ width: `${(done / setupSteps.length) * 100}%` }} />
          </div>
          <span className="tabular text-sm font-semibold">{done}/{setupSteps.length}</span>
        </div>
        <ul className="mt-3 divide-y divide-line">
          {setupSteps.slice(0, 7).map((s) => (
            <li key={s.id}>
              <Link href={stepHref[s.id] ?? "/dashboard/setup"} className="flex items-center gap-3 py-2.5 text-sm">
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${s.done ? "bg-moss text-white" : "border border-line text-transparent"}`}>
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg>
                </span>
                <span className={`min-w-0 flex-1 truncate font-medium ${s.done ? "text-muted line-through" : ""}`}>{s.label}</span>
                {!s.done && <Icon name="arrow" className="h-4 w-4 shrink-0 text-muted" />}
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/dashboard/business" className="mt-4 flex items-center justify-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-white hover:bg-moss-deep">
          Next: business profile <Icon name="arrow" className="h-4 w-4" />
        </Link>
      </article>
    </section>

    <section className="mt-4 grid gap-4 lg:grid-cols-2">
      <article className="rounded-2xl border border-line bg-card p-5 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">Catalog snapshot</h2>
          <Link href="/dashboard/products" className="text-sm font-semibold text-moss">Manage products</Link>
        </div>
        <ul className="mt-3 divide-y divide-line">
          {demoShop.products.map((p, i) => (
            <li key={p.sku} className="flex items-center gap-3 py-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-tint text-moss"><Icon name={productIcon[i]} className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-sm">{p.name}</b>
                <span className="text-[13px] text-muted">{p.sku} · {p.stock > 0 ? `stock ${p.stock}` : "out of stock"}</span>
              </span>
              <b className="tabular text-sm">৳{p.priceBdt.toLocaleString("en-BD")}</b>
            </li>
          ))}
        </ul>
        <p className="pt-2 text-[13px] text-muted">Demo catalog. Prices and stock here are what the assistant is allowed to say.</p>
      </article>

      <article className="rounded-2xl border border-line bg-card p-5 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">Recent activity</h2>
          <Link href="/dashboard/credits" className="text-sm font-semibold text-moss">Credits and usage</Link>
        </div>
        <ul className="mt-3 divide-y divide-line">
          {activity.map(([h, s]) => (
            <li key={h} className="flex items-center gap-3 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper text-moss"><Icon name="zap" className="h-4 w-4" /></span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{h}</span>
                <span className="block truncate text-[13px] text-muted">{s} · demo</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 rounded-xl bg-paper px-4 py-3 text-sm leading-6">
          No orders yet in this demo. <Link href="/dashboard/inbox" className="font-semibold text-moss">Try the inbox simulator</Link> to create one.
        </div>
      </article>
    </section>
  </Shell>;
}
