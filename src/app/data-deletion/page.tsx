import Link from "next/link";

export default function Page() {
  return <main className="mx-auto w-full max-w-3xl p-5 sm:p-8">
    <Link href="/" className="text-2xl font-black">cbot<span className="text-signal">.</span></Link>
    <h1 className="mt-6 text-3xl font-black">Data deletion</h1>
    <div className="mt-4 space-y-3 text-sm leading-7 text-muted">
      <p>Remove cbot in Facebook Settings → Apps and Websites. Meta sends a signed deletion request to <code>/api/meta/data-deletion</code>; we verify it, delete your conversations/messages, wipe personal fields from orders, and return a confirmation code.</p>
      <p>You can also ask the shop directly to delete your chat and order contact details. Demo data in your own browser can be cleared by clearing site data.</p>
      <p><Link className="font-semibold text-moss" href="/privacy">Privacy policy</Link></p>
    </div>
  </main>;
}
