import Shell from "@/components/Shell";
import { getMediaConfig, mediaHealth } from "@/lib/media";

export const dynamic = "force-dynamic";

export default function Page() {
  const health = mediaHealth(getMediaConfig());
  const rows: [string, boolean, string][] = [
    ["MODEL_PROVIDER_API_KEY", health.apiKeySet, "Vision + STT + embeddings provider key — user-only, secure env entry"],
    ["VISION_MODEL", health.visionModelSet, "Photo-to-catalog matching model name"],
    ["STT_MODEL", health.sttModelSet, "Voice-note transcription model name (Bangla/Banglish accuracy to test)"],
    ["EMBEDDING_MODEL", health.embeddingModelSet, "Catalog/knowledge indexing embeddings model name"],
  ];
  return <Shell title="Photo + voice">
    <section className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <article className="min-w-0 rounded-3xl border border-line bg-card p-6">
        <p className="text-sm font-semibold text-muted">Media providers (vision / STT / embeddings)</p>
        <h2 className="mt-2 text-2xl font-black">{health.status === "not_connected" ? "Not connected" : "Keys present — unverified"}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">{health.note}</p>
        <ul className="mt-4 space-y-2">
          {rows.map(([name, set, why]) => <li key={name} className="rounded-xl bg-paper px-3 py-2 text-sm">
            <span className="flex flex-wrap justify-between gap-2"><code className="break-all font-semibold">{name}</code><b>{set ? "Set in env" : "Not set"}</b></span>
            <span className="mt-1 block text-muted">{why}</span></li>)}
        </ul>
        <p className="mt-4 text-sm text-muted">Health booleans only at <code>/api/meta/health</code> — secret values are never shown.</p>
      </article>
      <article className="min-w-0 rounded-3xl border border-line bg-card p-6">
        <h2 className="text-xl font-bold">How photo + voice works</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6">
          <li><b>Photo:</b> customer photo → catalog match candidates with confidence → at/above {Math.round(health.matchThreshold * 100)}% threshold, grounded price/stock reply + product card. Below threshold or ambiguous → human handover, no invented product.</li>
          <li><b>Voice:</b> voice note → speech-to-text transcript → same grounded reply/order flow. Reply is always text/card — <b>no TTS voice reply</b>.</li>
          <li><b>Pricing (proposed, configurable):</b> photo job {health.photoCredits} credits, voice job {health.voiceCredits} credits, 1 credit = ৳1. Failed or not-configured job = 0 charge, ledger line still written.</li>
          <li><b>Download guard:</b> Meta CDN hosts only, https, photo ≤10 MB image, voice ≤25 MB audio — SSRF, type and size checked before any provider call.</li>
          <li><b>Simulator:</b> Inbox photo/voice presets use deterministic <b>mock</b> providers, labelled in every message. Mock never runs on real webhook media.</li>
        </ul>
        <p className="mt-3 text-sm text-muted">Owner steps: choose provider, set key + model names in server env only, test Bangla voice accuracy and photo match on a test Page before live.</p>
      </article>
    </section>
  </Shell>;
}
