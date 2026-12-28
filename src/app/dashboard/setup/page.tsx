import Link from "next/link";
import Shell from "@/components/Shell";
import Icon from "@/components/icons";
import { setupSteps } from "@/lib/seed";
const stepHref: Record<string, string> = {
  account: "/login", workspace: "/dashboard/business", business: "/dashboard/business", catalog: "/dashboard/products",
  knowledge: "/dashboard/knowledge", delivery: "/dashboard/delivery", offers: "/dashboard/delivery",
  agent: "/dashboard/agent-desk", test: "/dashboard/inbox", channel: "/dashboard/channels",
  credits: "/dashboard/billing", live: "/dashboard/channels",
};
export default function Page() {
  return <Shell title="Setup checklist">
    <ol className="mt-6 overflow-hidden rounded-2xl border border-line bg-card shadow-card">
      {setupSteps.map((s, i) => <li key={s.id} className="border-b border-line last:border-b-0">
        <Link href={stepHref[s.id] ?? "/dashboard"} className="flex flex-wrap items-center gap-3 px-5 py-4 hover:bg-paper">
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.done ? "bg-moss text-white" : "border border-line text-muted"}`}>
            {s.done ? <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg> : i + 1}
          </span>
          <span className="min-w-0 flex-1"><b className={s.done ? "text-muted line-through" : ""}>{s.label}</b><span className="block text-sm text-muted">{s.labelBn}</span></span>
          <span className={`rounded-full px-3 py-1 text-[13px] font-semibold ${s.done ? "bg-tint text-moss" : "bg-paper text-muted"}`}>{s.done ? "Done" : "To do"}</span>
          <Icon name="arrow" className="h-4 w-4 text-muted" />
        </Link></li>)}
    </ol>
  </Shell>;
}
