import Link from "next/link";

export default function Page() {
  return <main className="mx-auto w-full max-w-3xl p-5 sm:p-8">
    <Link href="/" className="text-2xl font-black">cbot<span className="text-signal">.</span></Link>
    <h1 className="mt-6 text-3xl font-black">Privacy policy</h1>
    <div className="mt-4 space-y-3 text-sm leading-7 text-muted">
      <p>cbot is an AI sales assistant for shops. When you message a connected Facebook Page or website chat, cbot processes your message, Page-scoped ID, and any name/phone/address you give for an order, only to answer from the shop catalog, take the order, and hand over to a human when needed. Replies are AI-generated and disclosed; a human confirms orders.</p>
      <p>Data is stored in the shop workspace database when connected, and sent to the configured AI model provider only to generate a reply. We do not sell personal data. Order records may be kept for shop accounting; personal fields are wiped on a deletion request.</p>
      <p>To delete your data, use Facebook Settings → Apps and Websites → remove cbot (Meta sends us a signed deletion request), or contact the shop. See <Link className="font-semibold text-moss" href="/data-deletion">data deletion</Link>.</p>
      <p>Owner note: before public launch, replace this page with the operating business name, contact email, retention period and model provider name.</p>
    </div>
  </main>;
}
