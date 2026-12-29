import Shell from "@/components/Shell";
import { EmptyState } from "@/components/RealDashboard";
import { requireDashboardUser } from "@/lib/dashboard-data";
import { loadBrain } from "@/lib/brain-db";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireDashboardUser();
  const brain = await loadBrain(user.workspaceId);
  return <Shell title="Knowledge + saved replies">
    <section className="mt-6 grid gap-4 lg:grid-cols-2">
      <article className="rounded-2xl border border-line bg-card p-5 shadow-card">
        <h2 className="text-lg font-bold">Knowledge ({brain.knowledge.length})</h2>
        {brain.knowledge.length === 0
          ? <p className="mt-2 text-sm leading-6 text-muted">No knowledge entries yet. The assistant will hand over instead of inventing policy answers.</p>
          : <ul className="mt-3 divide-y divide-line">{brain.knowledge.map((k) => (
              <li key={k.id} className="py-3 text-sm"><b className="block">{k.question || "Answer"}</b>
              <span className="text-muted">{k.answer}</span></li>))}</ul>}
      </article>
      <article className="rounded-2xl border border-line bg-card p-5 shadow-card">
        <h2 className="text-lg font-bold">Saved replies ({brain.savedReplies.length})</h2>
        {brain.savedReplies.length === 0
          ? <p className="mt-2 text-sm leading-6 text-muted">No saved replies yet.</p>
          : <ul className="mt-3 divide-y divide-line">{brain.savedReplies.map((s) => (
              <li key={s.id} className="py-3 text-sm"><b className="block">{s.name ?? s.trigger}</b>
              <span className="text-muted">{s.answer}</span></li>))}</ul>}
      </article>
    </section>
    {brain.knowledge.length === 0 && brain.savedReplies.length === 0 && (
      <EmptyState title="Add your shop policies" body="Warranty, payment and return answers must come from you — cbot does not invent them." />)}
  </Shell>;
}
