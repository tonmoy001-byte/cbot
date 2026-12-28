import Shell from "@/components/Shell";
import { setupSteps } from "@/lib/seed";
export default function Page() {
  return <Shell title="Setup checklist">
    <ol className="mt-6 space-y-3">{setupSteps.map((s, i) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-4">
      <span className="min-w-0"><b>{i + 1}. {s.label}</b><span className="block text-sm text-muted">{s.labelBn}</span></span>
      <span className="rounded-full bg-paper px-3 py-1 text-sm font-semibold">{s.done ? "Done demo" : s.phase}</span></li>)}</ol>
  </Shell>;
}
