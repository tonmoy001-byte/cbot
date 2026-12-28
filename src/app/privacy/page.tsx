import Link from "next/link";

export default function Page() {
  return <main className="mx-auto w-full max-w-3xl p-5 sm:p-8">
    <Link href="/" className="text-2xl font-black">cbot<span className="text-signal">.</span></Link>
    <h1 className="mt-6 text-3xl font-black">Privacy policy (draft placeholder)</h1>
    <div className="mt-4 space-y-3 text-sm leading-7 text-muted">
      <p>This is an honest placeholder, not a final legal policy. cbot is in development: no real Messenger Page is connected yet, no customer data is stored on a server in this phase, and demo state lives only in the visitor&apos;s browser.</p>
      <p>Before go-live, the owner must publish a real policy covering: what Messenger/comment data is processed, AI disclosure, model-provider processing, retention, and how a customer requests deletion. See <Link className="font-semibold text-moss" href="/data-deletion">data deletion</Link>.</p>
    </div>
  </main>;
}
