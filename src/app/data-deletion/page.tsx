import Link from "next/link";

export default function Page() {
  return <main className="mx-auto w-full max-w-3xl p-5 sm:p-8">
    <Link href="/" className="text-2xl font-black">cbot<span className="text-signal">.</span></Link>
    <h1 className="mt-6 text-3xl font-black">Data deletion (placeholder)</h1>
    <div className="mt-4 space-y-3 text-sm leading-7 text-muted">
      <p>Honest status: the Meta data-deletion callback (<code>/api/meta/data-deletion</code>) is not live yet — it needs the Meta app secret, a database and stored user records, none of which exist in this phase. It returns <code>not_configured</code> instead of pretending deletion ran.</p>
      <p>No customer data is stored server-side right now. Demo data can be cleared by clearing browser site data. Before go-live, the owner must wire signed-request verification and real deletion, then update this page with contact instructions.</p>
      <p><Link className="font-semibold text-moss" href="/privacy">Privacy policy placeholder</Link></p>
    </div>
  </main>;
}
