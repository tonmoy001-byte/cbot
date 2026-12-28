import { answer, bdt, findDelivery, findProduct, type Brain, type Product } from "./catalog";
import { createOrder, type Conversation, type EngineState, type FeedItem, type LedgerLine } from "./conversation";

/**
 * Phase 4 — photo match + voice-note code, keys later, fail-closed.
 * Real vision/STT/embeddings need a provider key + model names in server
 * env (user-only, secure entry, never chat). Without them every real job
 * returns not_configured and charges 0. Deterministic mock providers exist
 * ONLY for the labelled simulator — they never run on real webhook media.
 * Voice in, text/card out. No TTS anywhere.
 */

export type MediaConfig = {
  apiKey?: string; baseUrl: string;
  visionModel?: string; sttModel?: string; embeddingModel?: string;
  photoCredits: number; voiceCredits: number; matchThreshold: number;
};
const num = (v: string | undefined, fallback: number) => {
  const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : fallback;
};
export function getMediaConfig(env: Record<string, string | undefined> = process.env): MediaConfig {
  return {
    apiKey: env.MODEL_PROVIDER_API_KEY || undefined,
    baseUrl: (env.MEDIA_PROVIDER_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
    visionModel: env.VISION_MODEL || undefined,
    sttModel: env.STT_MODEL || undefined,
    embeddingModel: env.EMBEDDING_MODEL || undefined,
    photoCredits: num(env.MEDIA_PHOTO_CREDITS, 2),
    voiceCredits: num(env.MEDIA_VOICE_CREDITS, 3),
    matchThreshold: Math.min(1, Math.max(0, num(env.MEDIA_MATCH_THRESHOLD, 0.75))),
  };
}
export const mediaHealth = (c: MediaConfig) => ({
  configured: Boolean(c.apiKey && c.visionModel && c.sttModel),
  apiKeySet: Boolean(c.apiKey),
  visionModelSet: Boolean(c.visionModel),
  sttModelSet: Boolean(c.sttModel),
  embeddingModelSet: Boolean(c.embeddingModel),
  photoCredits: c.photoCredits, voiceCredits: c.voiceCredits,
  matchThreshold: c.matchThreshold, tts: "none — voice in, text/card out",
  status: c.apiKey && c.visionModel && c.sttModel ? "keys-present-unverified" : "not_connected",
  note: c.apiKey
    ? "Provider key present in env; live model health is verified only after a real provider call by the owner."
    : "Not connected. No model provider key — real photo/voice jobs fail closed as not_configured, 0 charge. Mock providers run only in the labelled simulator.",
});

export type MediaError = "not_configured" | "provider_error" | "invalid_input" | "blocked_url" | "too_large" | "bad_type";
export type MatchCandidate = { productId: string; confidence: number };
export type PhotoInput = { url?: string; bytes?: Uint8Array; contentType?: string; mockLabel?: string };
export type VoiceInput = { url?: string; bytes?: Uint8Array; contentType?: string; mockLabel?: string; languageHint?: string };
export type PhotoResult = { ok: boolean; error?: MediaError; detail?: string; candidates: MatchCandidate[]; mock?: boolean };
export type VoiceResult = { ok: boolean; error?: MediaError; detail?: string; transcript?: string; language?: string; mock?: boolean };
export type EmbedResult = { ok: boolean; error?: MediaError; vectors: number[][]; mock?: boolean };

export interface VisionAdapter { matchPhoto(input: PhotoInput, brain: Brain): Promise<PhotoResult> }
export interface SttAdapter { transcribe(input: VoiceInput): Promise<VoiceResult> }
export interface EmbeddingsAdapter { embed(texts: string[]): Promise<EmbedResult> }
export type MediaAdapters = { vision: VisionAdapter; stt: SttAdapter; embeddings: EmbeddingsAdapter };

type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) =>
  Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** OpenAI-compatible HTTP adapters. Missing key/model => not_configured, fetch never called. */
export class HttpMediaAdapters implements MediaAdapters {
  vision: VisionAdapter; stt: SttAdapter; embeddings: EmbeddingsAdapter;
  constructor(private config: MediaConfig, private fetchFn: FetchFn = fetch as unknown as FetchFn) {
    const call = async (path: string, body: unknown) => {
      const res = await this.fetchFn(`${this.config.baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.config.apiKey}` },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`provider HTTP ${res.status}`);
      return obj(await res.json().catch(() => ({})));
    };
    this.vision = {
      matchPhoto: async (input, brain) => {
        if (!this.config.apiKey || !this.config.visionModel)
          return { ok: false, error: "not_configured", detail: "MODEL_PROVIDER_API_KEY / VISION_MODEL not set", candidates: [] };
        if (!input.url && !input.bytes) return { ok: false, error: "invalid_input", candidates: [] };
        const imageUrl = input.url ?? `data:${input.contentType ?? "image/jpeg"};base64,${Buffer.from(input.bytes!).toString("base64")}`;
        try {
          const data = await call("/chat/completions", {
            model: this.config.visionModel, temperature: 0,
            messages: [{ role: "user", content: [
              { type: "text", text: `Match this customer photo to ONE catalog product. Reply JSON only: {"candidates":[{"productId":"...","confidence":0.0}]}. Empty list if no match. Catalog: ${JSON.stringify(brain.products.map((p) => ({ productId: p.id, name: p.name, sku: p.sku, category: p.category })))}` },
              { type: "image_url", image_url: { url: imageUrl } },
            ] }],
          });
          const content = String(obj((data.choices as unknown[])?.[0]).message ? obj(obj((data.choices as unknown[])[0]).message).content ?? "" : "");
          const parsed = obj(JSON.parse(content.replace(/```json|```/g, "").trim()));
          const raw = Array.isArray(parsed.candidates) ? parsed.candidates : [];
          const candidates = raw.map((c) => ({ productId: String(obj(c).productId ?? ""), confidence: Number(obj(c).confidence ?? 0) }))
            .filter((c) => brain.products.some((p) => p.id === c.productId) && c.confidence >= 0 && c.confidence <= 1)
            .sort((a, b) => b.confidence - a.confidence).slice(0, 3);
          return { ok: true, candidates };
        } catch { return { ok: false, error: "provider_error", detail: "Vision provider call failed", candidates: [] }; }
      },
    };
    this.stt = {
      transcribe: async (input) => {
        if (!this.config.apiKey || !this.config.sttModel)
          return { ok: false, error: "not_configured", detail: "MODEL_PROVIDER_API_KEY / STT_MODEL not set" };
        if (!input.url && !input.bytes) return { ok: false, error: "invalid_input" };
        try {
          const data = await call("/audio/transcriptions", {
            model: this.config.sttModel, language: input.languageHint,
            ...(input.url ? { url: input.url } : { audio_base64: Buffer.from(input.bytes!).toString("base64"), content_type: input.contentType ?? "audio/ogg" }),
          });
          const transcript = typeof data.text === "string" ? data.text.trim() : "";
          if (!transcript) return { ok: false, error: "provider_error", detail: "Empty transcript" };
          return { ok: true, transcript, language: typeof data.language === "string" ? data.language : undefined };
        } catch { return { ok: false, error: "provider_error", detail: "STT provider call failed" }; }
      },
    };
    this.embeddings = {
      embed: async (texts) => {
        if (!this.config.apiKey || !this.config.embeddingModel)
          return { ok: false, error: "not_configured", vectors: [] };
        try {
          const data = await call("/embeddings", { model: this.config.embeddingModel, input: texts });
          const rows = Array.isArray(data.data) ? data.data : [];
          const vectors = rows.map((r) => (Array.isArray(obj(r).embedding) ? (obj(r).embedding as number[]) : []));
          if (!vectors.length || vectors.some((v) => !v.length)) return { ok: false, error: "provider_error", vectors: [] };
          return { ok: true, vectors };
        } catch { return { ok: false, error: "provider_error", vectors: [] }; }
      },
    };
  }
}

/** Deterministic mock providers — simulator only, always labelled mock. */
export class MockMediaAdapters implements MediaAdapters {
  vision: VisionAdapter = {
    matchPhoto: async (input, brain) => {
      const label = (input.mockLabel ?? "").toLowerCase();
      if (label.includes("fail")) return { ok: false, error: "provider_error", detail: "Mock vision failure (simulated)", candidates: [], mock: true };
      if (label.includes("blurry") || label.includes("low")) {
        const p = findProduct("earbuds", brain);
        return { ok: true, mock: true, candidates: p ? [{ productId: p.id, confidence: 0.42 }] : [] };
      }
      const product = brain.products.find((p) => label && (label.includes(p.id) || p.aliases.some((a) => label.includes(a.toLowerCase())) || label.includes(p.photoLabel.toLowerCase())));
      if (!product) return { ok: true, mock: true, candidates: [] };
      const others = brain.products.filter((p) => p.id !== product.id).slice(0, 1)
        .map((p) => ({ productId: p.id, confidence: 0.18 }));
      return { ok: true, mock: true, candidates: [{ productId: product.id, confidence: 0.93 }, ...others] };
    },
  };
  stt: SttAdapter = {
    transcribe: async (input) => {
      const label = (input.mockLabel ?? "").toLowerCase();
      if (label.includes("fail")) return { ok: false, error: "provider_error", detail: "Mock STT failure (simulated)", mock: true };
      if (label.includes("order"))
        return { ok: true, mock: true, language: "bn", transcript: "earbuds 1 ta order korte chai, Dhaka delivery. Name Rahim Uddin, phone 01712345678, address House 12 Road 5 Dhanmondi Dhaka" };
      if (label.includes("price") || label.includes("dam"))
        return { ok: true, mock: true, language: "bn", transcript: "earbuds dam koto? stock ache?" };
      if (label.includes("tshirt") || label.includes("t-shirt"))
        return { ok: true, mock: true, language: "bn", transcript: "T-shirt L size ache?" };
      return { ok: true, mock: true, transcript: "" };
    },
  };
  embeddings: EmbeddingsAdapter = {
    embed: async (texts) => ({ ok: true, mock: true, vectors: texts.map((t) => [t.length % 7, t.split(" ").length % 5, 1]) }),
  };
}

/** Attachment download guard: Meta CDN hosts only, https, size + type caps. */
export const META_CDN_SUFFIXES = [".fbcdn.net", ".facebook.com", ".fbsbx.com"];
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_VOICE_BYTES = 25 * 1024 * 1024;
export function validateAttachmentUrl(raw: string): { ok: boolean; error?: MediaError; detail?: string; url?: URL } {
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, error: "blocked_url", detail: "Unparseable URL" }; }
  if (url.protocol !== "https:") return { ok: false, error: "blocked_url", detail: "Only https attachment URLs" };
  if (url.username || url.password) return { ok: false, error: "blocked_url", detail: "Credentials in URL blocked" };
  if (url.port && url.port !== "443") return { ok: false, error: "blocked_url", detail: "Non-standard port blocked" };
  const host = url.hostname.toLowerCase();
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host === "localhost" || host.endsWith(".local"))
    return { ok: false, error: "blocked_url", detail: "IP/local hosts blocked (SSRF guard)" };
  if (!META_CDN_SUFFIXES.some((s) => host === s.slice(1) || host.endsWith(s)))
    return { ok: false, error: "blocked_url", detail: `Host not on Meta CDN allowlist: ${host}` };
  return { ok: true, url };
}
type DownloadFetch = (url: string, init: { redirect: "error" }) =>
  Promise<{ ok: boolean; status: number; headers: { get: (n: string) => string | null }; arrayBuffer: () => Promise<ArrayBuffer> }>;
export async function downloadAttachment(
  rawUrl: string, kind: "photo" | "voice",
  fetchFn: DownloadFetch = fetch as unknown as DownloadFetch,
): Promise<{ ok: boolean; error?: MediaError; detail?: string; bytes?: Uint8Array; contentType?: string }> {
  const v = validateAttachmentUrl(rawUrl);
  if (!v.ok) return v;
  const max = kind === "photo" ? MAX_PHOTO_BYTES : MAX_VOICE_BYTES;
  try {
    const res = await fetchFn(v.url!.toString(), { redirect: "error" });
    if (!res.ok) return { ok: false, error: "provider_error", detail: `Attachment HTTP ${res.status}` };
    const contentType = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const typeOk = kind === "photo" ? contentType.startsWith("image/") : contentType.startsWith("audio/") || contentType === "video/mp4";
    if (!typeOk) return { ok: false, error: "bad_type", detail: `Unexpected content-type ${contentType || "(none)"}` };
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > max) return { ok: false, error: "too_large", detail: `Declared ${declared} bytes > cap ${max}` };
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > max) return { ok: false, error: "too_large", detail: `${bytes.byteLength} bytes > cap ${max}` };
    if (bytes.byteLength === 0) return { ok: false, error: "invalid_input", detail: "Empty attachment" };
    return { ok: true, bytes, contentType };
  } catch { return { ok: false, error: "provider_error", detail: "Attachment download failed" }; }
}

/** Match decision: threshold + margin. Low confidence never names a product. */
export function decidePhotoMatch(candidates: MatchCandidate[], brain: Brain, threshold = 0.75):
  { decision: "match" | "handover"; product?: Product; confidence?: number; reason: string } {
  const sorted = [...candidates].sort((a, b) => b.confidence - a.confidence);
  const top = sorted[0];
  if (!top) return { decision: "handover", reason: "no-candidate" };
  const product = brain.products.find((p) => p.id === top.productId);
  if (!product) return { decision: "handover", reason: "candidate-not-in-catalog" };
  if (top.confidence < threshold) return { decision: "handover", confidence: top.confidence, reason: "low-confidence" };
  const second = sorted[1];
  if (second && top.confidence - second.confidence < 0.1)
    return { decision: "handover", confidence: top.confidence, reason: "ambiguous-top-two" };
  return { decision: "match", product, confidence: top.confidence, reason: "above-threshold" };
}

let seq = 5000;
const id = (p: string) => `${p}${++seq}`;
const patchConv = (s: EngineState, convId: string, fn: (c: Conversation) => Conversation): EngineState =>
  ({ ...s, conversations: s.conversations.map((c) => (c.id === convId ? fn(c) : c)) });
const addFeed = (s: EngineState, kind: FeedItem["kind"], text: string, at: number): EngineState =>
  ({ ...s, feed: [{ id: id("f"), kind, text, at }, ...s.feed].slice(0, 60) });
const addLedger = (s: EngineState, type: LedgerLine["type"], credits: number, note: string, at: number): EngineState =>
  ({ ...s, ledger: [{ id: id("l"), type, credits, balanceAfter: s.credits, note, at }, ...s.ledger] });
const addMsg = (s: EngineState, convId: string, from: "customer" | "cbot" | "system", text: string, at: number, meta?: string) =>
  patchConv(s, convId, (c) => ({ ...c, unread: from === "customer" ? c.unread + 1 : c.unread, messages: [...c.messages, { id: id("m"), from, text, at, meta }] }));

function mediaGate(s: EngineState, convId: string, cost: number, now: number, label: string):
  { blocked?: EngineState } {
  const conv = s.conversations.find((c) => c.id === convId);
  if (!conv) return { blocked: s };
  if (s.assistantStopped) {
    let next = patchConv(s, convId, (c) => ({ ...c, status: "needs-you" }));
    next = addMsg(next, convId, "system", `Assistant stopped (demo). ${label} not processed, no credit charged.`, now);
    return { blocked: addFeed(next, "notification", `Assistant stopped: ${label.toLowerCase()} waiting, no charge.`, now) };
  }
  if (conv.mode === "human") {
    const next = patchConv(s, convId, (c) => ({ ...c, status: "needs-you" }));
    return { blocked: addFeed(next, "notification", `${conv.customer} sent ${label.toLowerCase()} during human mode — AI silent, no charge.`, now) };
  }
  if (s.credits < cost) {
    let next = patchConv(s, convId, (c) => ({ ...c, status: "needs-you" }));
    next = addMsg(next, convId, "system", `No credits left (demo). ${label} not processed, no charge.`, now);
    return { blocked: addFeed(next, "notification", `Out of credits (demo): ${label.toLowerCase()} not processed.`, now) };
  }
  return {};
}

/** Customer photo -> catalog match -> grounded text/card reply, or handover. */
export async function processPhoto(
  s: EngineState, brain: Brain, convId: string, input: PhotoInput,
  vision: VisionAdapter, pricing: { photoCredits: number; matchThreshold: number } = { photoCredits: 2, matchThreshold: 0.75 },
  now = Date.now(),
): Promise<{ state: EngineState; action: string; card?: { title: string; subtitle: string; buttons: { title: string; payload: string }[] } }> {
  let next = addMsg(s, convId, "customer", input.mockLabel ? `📷 Photo (simulated: ${input.mockLabel})` : "📷 Photo", now, "photo attachment");
  const gate = mediaGate(next, convId, pricing.photoCredits, now, "Photo");
  if (gate.blocked) return { state: gate.blocked, action: "photo_blocked_no_charge" };

  const r = await vision.matchPhoto(input, brain);
  if (!r.ok) {
    next = addLedger(next, "media-failed", 0, `Photo match ${r.error ?? "failed"} — not charged`, now);
    next = patchConv(next, convId, (c) => ({ ...c, mode: "human", status: "needs-you", autoRevertAt: now + 30 * 60_000, handoverReason: `photo ${r.error ?? "failed"}` }));
    next = addMsg(next, convId, "system", r.error === "not_configured"
      ? "Photo matching not connected (no vision provider key). Handover to human, no credit charged."
      : "Photo matching failed. Handover to human, no credit charged.", now);
    return { state: addFeed(next, "notification", `Photo ${r.error ?? "failed"}: handover, 0 credit.`, now), action: `photo_${r.error ?? "failed"}` };
  }
  const cost = pricing.photoCredits;
  next = { ...next, credits: next.credits - cost };
  const d = decidePhotoMatch(r.candidates, brain, pricing.matchThreshold);
  next = addLedger(next, "photo-match", cost,
    `Photo match job (${r.mock ? "mock simulator" : "vision provider"}) → ${d.decision} (${d.reason})`, now);
  if (d.decision === "handover" || !d.product) {
    next = patchConv(next, convId, (c) => ({ ...c, mode: "human", status: "needs-you", autoRevertAt: now + 30 * 60_000, handoverReason: `photo ${d.reason}` }));
    next = addMsg(next, convId, "cbot",
      "Photo ta clear bujhte parini, tai guess kore product/dam bolbo na. Human agent check kore janabe. (AI assistant)",
      now, `photo handover · ${d.reason} · credit ${cost}${r.mock ? " · mock" : ""}`);
    return { state: addFeed(next, "notification", `Photo low-confidence/no-match: handover, credit ${cost}.`, now), action: "photo_handover" };
  }
  const p = d.product;
  const stockLine = p.stock > 0 ? `stock ${p.stock}` : "ekhon stock out (0)";
  next = addMsg(next, convId, "cbot",
    `Photo te mone hocche eta amader ${p.name} — dam ${bdt(p.priceBdt)}, ${stockLine}. Thik hole order korte name, phone, address din. (AI assistant${r.mock ? ", mock match" : ""})`,
    now, `photo match ${Math.round((d.confidence ?? 0) * 100)}% · credit ${cost}${r.mock ? " · mock" : ""}`);
  return {
    state: addFeed(next, "activity", `Photo matched ${p.sku} (${Math.round((d.confidence ?? 0) * 100)}%), credit ${cost}, balance ${next.credits}.`, now),
    action: "photo_matched",
    card: { title: p.name, subtitle: `${bdt(p.priceBdt)} · ${stockLine}`, buttons: [{ title: "Order", payload: `ORDER_${p.id}` }, { title: "Human agent", payload: "HANDOVER" }] },
  };
}

/** Parse a complete order from a transcript; returns null unless every field is present. */
export function parseOrderFromTranscript(transcript: string, brain: Brain) {
  const product = findProduct(transcript, brain);
  const phone = transcript.replace(/[\s-]/g, "").match(/01[3-9]\d{8}/)?.[0];
  const name = transcript.match(/name\s+([A-Za-z][A-Za-z ]{1,40}?)(?:,| phone| address|$)/i)?.[1]?.trim();
  const address = transcript.match(/address\s+(.+)$/i)?.[1]?.trim();
  const zone = findDelivery(transcript, brain)?.zone;
  const qty = Number((transcript.match(/(\d+)\s*(?:ta(?![a-z])|pcs|piece|টি)/) ?? [])[1] ?? 1);
  if (!product || !phone || !name || !address || !zone) return null;
  return { productId: product.id, qty, zone, discountReq: 0, name, phone, address };
}

/** Voice note -> STT transcript -> same grounded flow. Reply is text/card, never TTS. */
export async function processVoice(
  s: EngineState, brain: Brain, convId: string, input: VoiceInput,
  stt: SttAdapter, pricing: { voiceCredits: number } = { voiceCredits: 3 },
  now = Date.now(),
): Promise<{ state: EngineState; action: string; transcript?: string }> {
  let next = addMsg(s, convId, "customer", input.mockLabel ? `🎙️ Voice note (simulated: ${input.mockLabel})` : "🎙️ Voice note", now, "voice attachment");
  const gate = mediaGate(next, convId, pricing.voiceCredits, now, "Voice note");
  if (gate.blocked) return { state: gate.blocked, action: "voice_blocked_no_charge" };

  const r = await stt.transcribe(input);
  if (!r.ok || !r.transcript?.trim()) {
    next = addLedger(next, "media-failed", 0, `Voice STT ${r.error ?? "empty-transcript"} — not charged`, now);
    next = patchConv(next, convId, (c) => ({ ...c, mode: "human", status: "needs-you", autoRevertAt: now + 30 * 60_000, handoverReason: `voice ${r.error ?? "empty"}` }));
    next = addMsg(next, convId, "system", r.error === "not_configured"
      ? "Voice transcription not connected (no STT provider key). Handover to human, no credit charged."
      : "Voice note bujhte parini. Handover to human, no credit charged.", now);
    return { state: addFeed(next, "notification", `Voice ${r.error ?? "empty"}: handover, 0 credit.`, now), action: `voice_${r.error ?? "empty"}` };
  }
  const transcript = r.transcript.trim();
  const cost = pricing.voiceCredits;
  next = { ...next, credits: next.credits - cost };
  next = addMsg(next, convId, "system", `Transcript${r.mock ? " (mock STT)" : ""}: “${transcript}”`, now, "voice transcript · reply is text, no TTS");

  const orderInput = parseOrderFromTranscript(transcript, brain);
  if (orderInput) {
    const created = createOrder(next, brain, { conversationId: convId, ...orderInput }, now);
    if (!created.error && created.order) {
      next = addLedger(created.state, "voice-note", cost, `Voice note → transcript → order ${created.order.id} (${r.mock ? "mock simulator" : "STT provider"})`, now);
      return { state: addFeed(next, "activity", `Voice order ${created.order.id}, credit ${cost}, balance ${next.credits}.`, now), action: "voice_order", transcript };
    }
  }
  const a = answer(transcript, brain);
  const isHandover = a.source === "handover";
  next = addLedger(next, "voice-note", cost, `Voice note → transcript → ${a.source} reply (${r.mock ? "mock simulator" : "STT provider"})`, now);
  if (isHandover)
    next = patchConv(next, convId, (c) => ({ ...c, mode: "human", status: "needs-you", autoRevertAt: now + 30 * 60_000, handoverReason: a.facts.join(", ") }));
  next = addMsg(next, convId, "cbot", a.text, now, `voice→text · ${a.source} · credit ${cost}${r.mock ? " · mock" : ""} · no TTS`);
  return { state: addFeed(next, isHandover ? "notification" : "activity", `Voice reply (${a.source}), credit ${cost}, balance ${next.credits}.`, now), action: isHandover ? "voice_handover" : "voice_replied", transcript };
}
