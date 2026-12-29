import { createHmac, timingSafeEqual } from "node:crypto";
import { emptyBrain, type Brain } from "./catalog";
import { applyPayload, flushBatch, outboundText, receiveMessage, emptyEngine, type EngineState } from "./conversation";
import type { Outbound } from "./sequence";
import { downloadAttachment, processPhoto, processVoice, type MediaAdapters, type MediaConfig } from "./media";
import { commentAction, commentLeadRecord, type PostCommentRule, type PostRuleStore } from "./gaps";
import { defaultChannel, getChannelSettings, type ChannelSettings, type ChannelStore } from "./complete";

/**
 * Phase 3 — Meta Messenger channel code, credential-gated, fail-closed.
 * No token/secret configured => sends return not_configured, webhook POST
 * returns 503, nothing is faked. Real keys are user-only, via secure env
 * entry, never in chat. Server state is in-memory until the DB phase:
 * conversations/dedupe reset on restart (documented, not hidden).
 */

export type MetaConfig = {
  appId?: string; appSecret?: string; verifyToken?: string;
  pageAccessToken?: string; pageId?: string; graphVersion: string;
};
/** Trim + strip wrapping quotes (common Vercel paste artefact). */
const clean = (v: string | undefined): string | undefined => {
  let s = v?.trim();
  if (s && s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))))
    s = s.slice(1, -1).trim();
  return s || undefined;
};
export function getMetaConfig(env: Record<string, string | undefined> = process.env): MetaConfig {
  // Canonical names first; FB_* aliases from the earlier Vercel setup still work.
  return {
    appId: clean(env.META_APP_ID) ?? clean(env.FB_APP_ID),
    appSecret: clean(env.META_APP_SECRET) ?? clean(env.FB_APP_SECRET),
    verifyToken: clean(env.META_WEBHOOK_VERIFY_TOKEN) ?? clean(env.FB_VERIFY_TOKEN),
    pageAccessToken: clean(env.PAGE_ACCESS_TOKEN) ?? clean(env.META_PAGE_ACCESS_TOKEN),
    pageId: clean(env.META_PAGE_ID),
    graphVersion: clean(env.META_GRAPH_VERSION) ?? "v21.0",
  };
}
export const metaHealth = (c: MetaConfig) => ({
  configured: Boolean(c.appSecret && c.verifyToken && c.pageAccessToken),
  appIdSet: Boolean(c.appId),
  webhookVerifyTokenSet: Boolean(c.verifyToken),
  appSecretSet: Boolean(c.appSecret),
  pageAccessTokenSet: Boolean(c.pageAccessToken),
  pageIdSet: Boolean(c.pageId),
  status: c.pageAccessToken ? "token-present-unverified" : "not_connected",
  note: c.pageAccessToken
    ? "Token present in env; live Page health is verified only after a real Graph API check by the owner."
    : "Not connected. No Page token configured — sends fail closed as not_configured.",
});

/** GET webhook verification handshake. Returns challenge or null. */
export function verifyWebhookChallenge(
  params: { mode?: string | null; token?: string | null; challenge?: string | null },
  verifyToken?: string,
): string | null {
  if (!verifyToken) return null;
  if (params.mode !== "subscribe" || !params.challenge) return null;
  const a = Buffer.from(params.token ?? ""), b = Buffer.from(verifyToken);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return params.challenge;
}

/** X-Hub-Signature-256 validation over the raw body. Fail closed. */
export function verifySignature(rawBody: string, header: string | null, appSecret?: string): boolean {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const got = header.slice("sha256=".length).trim().toLowerCase();
  const a = Buffer.from(got), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type Attachment = { type: string; url?: string };
export type MetaEvent = {
  kind: "message" | "postback" | "comment";
  pageId?: string; senderId?: string; recipientId?: string; timestamp: number;
  providerMessageId?: string; text?: string; attachments: Attachment[];
  postbackPayload?: string; isEcho?: boolean;
  commentId?: string; postId?: string; verb?: string; commentText?: string;
};

type AnyObj = Record<string, unknown>;
const obj = (v: unknown): AnyObj => (v && typeof v === "object" ? (v as AnyObj) : {});
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** Parse Messenger messaging + Page feed (comments) webhook payloads. */
export function parseWebhook(payload: unknown): MetaEvent[] {
  const events: MetaEvent[] = [];
  const entries = Array.isArray(obj(payload).entry) ? (obj(payload).entry as unknown[]) : [];
  for (const rawEntry of entries) {
    const entry = obj(rawEntry);
    const pageId = str(entry.id);
    const messaging = Array.isArray(entry.messaging) ? entry.messaging : [];
    for (const raw of messaging) {
      const m = obj(raw), sender = obj(m.sender), recipient = obj(m.recipient);
      const base = {
        pageId, senderId: str(sender.id), recipientId: str(recipient.id),
        timestamp: typeof m.timestamp === "number" ? m.timestamp : Date.now(), attachments: [] as Attachment[],
      };
      if (m.message) {
        const msg = obj(m.message);
        const atts = Array.isArray(msg.attachments) ? msg.attachments : [];
        events.push({
          ...base, kind: "message", providerMessageId: str(msg.mid), text: str(msg.text), postbackPayload: str(obj(msg.quick_reply).payload),
          isEcho: msg.is_echo === true,
          attachments: atts.map((a) => { const x = obj(a); return { type: str(x.type) ?? "unknown", url: str(obj(x.payload).url) }; }),
        });
      } else if (m.postback) {
        const pb = obj(m.postback);
        events.push({ ...base, kind: "postback", providerMessageId: str(pb.mid), text: str(pb.title), postbackPayload: str(pb.payload) });
      }
    }
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const raw of changes) {
      const ch = obj(raw), v = obj(ch.value);
      if (ch.field === "feed" && v.item === "comment") {
        events.push({
          kind: "comment", pageId, senderId: str(obj(v.from).id), timestamp: typeof v.created_time === "number" ? v.created_time * 1000 : Date.now(),
          attachments: [], commentId: str(v.comment_id), postId: str(v.post_id), verb: str(v.verb), commentText: str(v.message),
          providerMessageId: str(v.comment_id),
        });
      }
    }
  }
  return events;
}

/** Bounded dedupe by provider message id (in-memory until DB phase). */
export class Dedupe {
  private seen = new Set<string>();
  constructor(private max = 5000) {}
  /** true if already seen (duplicate), false if new (and records it). */
  check(id?: string): boolean {
    if (!id) return false;
    if (this.seen.has(id)) return true;
    this.seen.add(id);
    if (this.seen.size > this.max) this.seen.delete(this.seen.values().next().value as string);
    return false;
  }
}

export const WINDOW_MS = 24 * 60 * 60_000;
export const within24hWindow = (lastCustomerAt: number | null | undefined, now = Date.now()) =>
  typeof lastCustomerAt === "number" && now - lastCustomerAt < WINDOW_MS;

export type SendResult = { ok: boolean; error?: "not_configured" | "window_expired" | "graph_error"; detail?: string; providerMessageId?: string };
export type Card = { title: string; subtitle?: string; imageUrl?: string; buttons?: { title: string; payload?: string; url?: string }[] };

export interface ChannelAdapter {
  sendText(psid: string, text: string, lastCustomerAt?: number | null): Promise<SendResult>;
  sendCards(psid: string, cards: Card[], lastCustomerAt?: number | null): Promise<SendResult>;
  sendQuickReplies(psid: string, text: string, replies: { title: string; payload: string }[], lastCustomerAt?: number | null): Promise<SendResult>;
  sendMedia(psid: string, media: "image" | "video" | "audio", url: string, lastCustomerAt?: number | null): Promise<SendResult>;
  sendOutbound(psid: string, out: Outbound, lastCustomerAt?: number | null): Promise<SendResult>;
  replyToComment(commentId: string, text: string): Promise<SendResult>;
  hideComment(commentId: string): Promise<SendResult>;
  privateReply(commentId: string, text: string): Promise<SendResult>;
  deleteComment?(commentId: string): Promise<SendResult>;
  blockCommenter?(senderId: string): Promise<SendResult>;
}

type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Graph API adapter. No PAGE_ACCESS_TOKEN => not_configured, never a fake send. */
export class MetaChannelAdapter implements ChannelAdapter {
  constructor(private config: MetaConfig, private fetchFn: FetchFn = fetch as unknown as FetchFn) {}
  private async graph(path: string, body: unknown, method = "POST"): Promise<SendResult> {
    if (!this.config.pageAccessToken) return { ok: false, error: "not_configured", detail: "PAGE_ACCESS_TOKEN not set" };
    try {
      const res = await this.fetchFn(`https://graph.facebook.com/${this.config.graphVersion}/${path}`, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.config.pageAccessToken}` },
        body: JSON.stringify(body),
      });
      const data = obj(await res.json().catch(() => ({})));
      if (!res.ok) { const e = obj(data.error); return { ok: false, error: "graph_error", detail: `Graph HTTP ${res.status} code=${String(e.code ?? "?")} subcode=${String(e.error_subcode ?? "?")} ${String(e.message ?? "").slice(0, 160)}` }; }
      return { ok: true, providerMessageId: str(data.message_id) ?? str(data.id) };
    } catch {
      return { ok: false, error: "graph_error", detail: "Graph request failed" };
    }
  }
  private windowGate(lastCustomerAt?: number | null): SendResult | null {
    if (lastCustomerAt !== undefined && lastCustomerAt !== null && !within24hWindow(lastCustomerAt))
      return { ok: false, error: "window_expired", detail: "Outside Meta 24h messaging window — standard reply blocked" };
    return null;
  }
  async sendText(psid: string, text: string, lastCustomerAt?: number | null) {
    return this.windowGate(lastCustomerAt) ?? this.graph("me/messages", { recipient: { id: psid }, messaging_type: "RESPONSE", message: { text } });
  }
  async sendCards(psid: string, cards: Card[], lastCustomerAt?: number | null) {
    return this.windowGate(lastCustomerAt) ?? this.graph("me/messages", {
      recipient: { id: psid }, messaging_type: "RESPONSE",
      message: { attachment: { type: "template", payload: { template_type: "generic", elements: cards.slice(0, 10).map((c) => ({ title: c.title.slice(0, 80), subtitle: c.subtitle?.slice(0, 80), ...(c.imageUrl ? { image_url: c.imageUrl } : {}), buttons: (c.buttons ?? []).slice(0, 3).map((b) => b.url ? { type: "web_url", title: b.title.slice(0, 20), url: b.url } : { type: "postback", title: b.title.slice(0, 20), payload: b.payload }) })) } } },
    });
  }
  async sendQuickReplies(psid: string, text: string, replies: { title: string; payload: string }[], lastCustomerAt?: number | null) {
    return this.windowGate(lastCustomerAt) ?? this.graph("me/messages", {
      recipient: { id: psid }, messaging_type: "RESPONSE",
      message: { text, quick_replies: replies.map((r) => ({ content_type: "text", title: r.title, payload: r.payload })) },
    });
  }
  async sendMedia(psid: string, media: "image" | "video" | "audio", url: string, lastCustomerAt?: number | null) {
    if (!/^https:\/\//.test(url)) return { ok: false, error: "graph_error" as const, detail: "Media URL must be public https — nothing sent" };
    return this.windowGate(lastCustomerAt) ?? this.graph("me/messages", {
      recipient: { id: psid }, messaging_type: "RESPONSE",
      message: { attachment: { type: media, payload: { url, is_reusable: false } } },
    });
  }
  /** Send one sequence step. Cards without image still send (generic template); text fallback on card failure handled by caller. */
  async sendOutbound(psid: string, out: Outbound, lastCustomerAt?: number | null): Promise<SendResult> {
    if (out.kind === "text") return this.sendText(psid, out.text, lastCustomerAt);
    if (out.kind === "media") {
      const r = await this.sendMedia(psid, out.media, out.url, lastCustomerAt);
      if (r.ok && out.caption) return this.sendText(psid, out.caption, lastCustomerAt);
      return r;
    }
    if (out.kind === "cards") {
      const r = await this.sendCards(psid, out.cards, lastCustomerAt);
      return r.ok ? r : this.sendText(psid, outboundText(out), lastCustomerAt);
    }
    return this.sendQuickReplies(psid, out.text, out.replies, lastCustomerAt);
  }
  replyToComment(commentId: string, text: string) { return this.graph(`${commentId}/comments`, { message: text }); }
  hideComment(commentId: string) { return this.graph(commentId, { is_hidden: true }); }
  privateReply(commentId: string, text: string) { return this.graph(`${commentId}/private_replies`, { message: text }); }
  deleteComment(commentId: string) { return this.graph(commentId, {}, "DELETE"); }
  blockCommenter(senderId: string) { return this.config.pageId ? this.graph(`${this.config.pageId}/blocked`, { psid: senderId }) : Promise.resolve({ ok: false, error: "not_configured" as const, detail: "PAGE_ID not set" }); }
}

export type CommentRules = { keywordPrivate: string[]; hideWords: string[]; autoReplyText: string; privateText: string };
export const defaultCommentRules: CommentRules = {
  keywordPrivate: ["price", "dam", "order", "inbox", "দাম"],
  hideWords: ["spam", "casino", "loan offer"],
  autoReplyText: "Thanks for your comment! Please check your inbox — our AI assistant (disclosed) will help with price and order details.",
  privateText: "Assalamu alaikum! This is the shop's AI assistant. Tell me which product you want — price, stock and delivery charge will be confirmed from our catalog.",
};
export function commentDecision(text: string, rules: CommentRules = defaultCommentRules): "hide" | "private-reply" | "auto-reply" {
  const n = text.toLowerCase();
  if (rules.hideWords.some((w) => n.includes(w.toLowerCase()))) return "hide";
  if (rules.keywordPrivate.some((w) => n.includes(w.toLowerCase()))) return "private-reply";
  return "auto-reply";
}

/**
 * Wire a parsed Meta event into the Phase 2 conversation engine.
 * In-memory engine until DB phase. Batch flush is scheduled by the route;
 * tests pass flushNow. Reply text comes from the grounded engine; sending
 * goes through the adapter (not_configured without a token).
 */
export type LeadRecord = ReturnType<typeof commentLeadRecord>;
export type HandlerDeps = {
  engine: EngineState; brain?: Brain; adapter: ChannelAdapter; dedupe: Dedupe;
  commentRules?: CommentRules; postCommentRules?: Record<string, PostCommentRule> | PostRuleStore;
  /** Per-page settings (single page or store) + expected page guard. */
  channel?: ChannelSettings; channelStore?: ChannelStore; expectedPageId?: string;
  /** Called when a sales lead is captured (comments/messenger, if enabled). */
  onLead?: (lead: LeadRecord) => void;
  now?: number; flushNow?: boolean; origin?: string;
  media?: { adapters: MediaAdapters; pricing: Pick<MediaConfig, "photoCredits" | "voiceCredits" | "matchThreshold"> };
};
export type HandlerResult = { engine: EngineState; action: string; send?: SendResult; conversationId?: string; lead?: LeadRecord; channel?: ChannelSettings };

export async function handleMetaEvent(ev: MetaEvent, deps: HandlerDeps): Promise<HandlerResult> {
  const now = deps.now ?? Date.now();
  const brain = deps.brain ?? emptyBrain;
  // Wrong-page guard: an event for another Page is never processed here.
  const expected = deps.expectedPageId ?? deps.channel?.pageId;
  if (expected && ev.pageId && ev.pageId !== expected)
    return { engine: deps.engine, action: "rejected_wrong_page" };
  const channel: ChannelSettings = deps.channel
    ?? (deps.channelStore && ev.pageId ? getChannelSettings(deps.channelStore, ev.pageId)
      : defaultChannel(ev.pageId ?? expected ?? ""));
  if (ev.isEcho) return { engine: deps.engine, action: "ignored_echo", channel };
  if (deps.dedupe.check(ev.providerMessageId)) return { engine: deps.engine, action: "duplicate_ignored" };

  if (ev.kind === "comment") {
    if (!channel.comments) return { engine: deps.engine, action: "comment_off_channel", channel };
    if (ev.verb && ev.verb !== "add") return { engine: deps.engine, action: "comment_ignored_verb", channel };
    const rules = deps.commentRules ?? defaultCommentRules;
    const post = ev.postId ? deps.postCommentRules?.[ev.postId] : undefined;
    const { action: decision, leadIntent } = commentAction(ev.commentText ?? "", rules, post);
    if (decision === "off") return { engine: deps.engine, action: "comment_off_per_post" };
    if (!ev.commentId) return { engine: deps.engine, action: "comment_no_id" };
    const gated = { ok: false, error: "not_configured" as const, detail: "adapter action not configured" };
    const send = decision === "hide" ? await deps.adapter.hideComment(ev.commentId)
      : decision === "delete" ? await (deps.adapter.deleteComment?.(ev.commentId) ?? gated)
      : decision === "block" ? await (ev.senderId ? deps.adapter.blockCommenter?.(ev.senderId) ?? gated : gated)
      : decision === "private-reply" ? await deps.adapter.privateReply(ev.commentId, rules.privateText)
      : await deps.adapter.replyToComment(ev.commentId, rules.autoReplyText);
    // Honest degradation: without engagement scopes (not requested — Meta
    // rejected them as invalid for this app) Graph comment actions fail.
    // Never claim success or capture a lead from a reply that did not send.
    if (!send.ok)
      return { engine: deps.engine, action: `comment_${decision}_failed_${send.error ?? "graph_error"}`, send, channel };
    let lead: LeadRecord | undefined;
    if (leadIntent && decision === "private-reply" && channel.salesLeads) {
      lead = commentLeadRecord({ pageId: ev.pageId, postId: ev.postId, commentId: ev.commentId,
        senderId: ev.senderId, text: ev.commentText ?? "" }, now);
      deps.onLead?.(lead);
    }
    return { engine: deps.engine, action: `comment_${decision}${leadIntent ? "_lead" : ""}`, send, lead, channel };
  }
  if (!channel.messenger) return { engine: deps.engine, action: "ignored_messenger_off", channel };

  const psid = ev.senderId ?? "unknown";
  const convId = `meta-${psid}`;
  let engine = deps.engine;
  if (!engine.conversations.some((c) => c.id === convId)) {
    engine = { ...engine, conversations: [...engine.conversations, {
      id: convId, customer: `Messenger customer ${psid.slice(-4)}`, channel: "Messenger",
      mode: "ai", status: "open", unread: 0, messages: [], pendingIds: [], batchDueAt: null, autoRevertAt: null,
    }] };
  }
  const tapPayload = ev.kind === "postback" ? ev.postbackPayload : ev.postbackPayload?.startsWith("CBOT_") ? ev.postbackPayload : undefined;
  if (tapPayload?.startsWith("CBOT_")) {
    const beforeTap = engine.conversations.find((c) => c.id === convId)?.messages.length ?? 0;
    engine = applyPayload(engine, brain, convId, tapPayload, now, deps.origin);
    const convTap = engine.conversations.find((c) => c.id === convId);
    const outs = convTap?.messages.slice(beforeTap).flatMap((m) => m.outbound ? [m.outbound] : []) ?? [];
    let send: SendResult | undefined;
    for (const out of outs) { send = await deps.adapter.sendOutbound(psid, out, now); if (!send.ok) break; }
    return { engine, action: send && !send.ok ? `payload_send_${send.error}` : "payload_replied", send, conversationId: convId };
  }
  const mediaAtt = ev.attachments.find((a) => a.type === "image" || a.type === "audio");
  if (mediaAtt && ev.kind === "message") {
    if (!deps.media) {
      engine = receiveMessage(engine, convId, `[${mediaAtt.type} attachment — media provider not connected, human will check]`, now);
      return { engine, action: "media_not_configured", conversationId: convId };
    }
    const kind = mediaAtt.type === "image" ? "photo" as const : "voice" as const;
    let input: { url?: string; bytes?: Uint8Array; contentType?: string } = {};
    if (mediaAtt.url) {
      const dl = await downloadAttachment(mediaAtt.url, kind);
      if (!dl.ok) {
        const failVision = { matchPhoto: async () => ({ ok: false, error: dl.error, detail: dl.detail, candidates: [] }) };
        const failStt = { transcribe: async () => ({ ok: false, error: dl.error, detail: dl.detail }) };
        const r = kind === "photo"
          ? await processPhoto(engine, brain, convId, {}, failVision, deps.media.pricing, now)
          : await processVoice(engine, brain, convId, {}, failStt, deps.media.pricing, now);
        return { engine: r.state, action: r.action, conversationId: convId };
      }
      input = { bytes: dl.bytes, contentType: dl.contentType };
    }
    const before = engine.conversations.find((c) => c.id === convId)?.messages.length ?? 0;
    const r = kind === "photo"
      ? await processPhoto(engine, brain, convId, input, deps.media.adapters.vision, deps.media.pricing, now)
      : await processVoice(engine, brain, convId, input, deps.media.adapters.stt, deps.media.pricing, now);
    engine = r.state;
    const conv = engine.conversations.find((c) => c.id === convId);
    const reply = conv?.messages.slice(before).find((m) => m.from === "cbot");
    if (!reply) return { engine, action: r.action, conversationId: convId };
    const lastCustomerAt = Math.max(...(conv?.messages.filter((m) => m.from === "customer").map((m) => m.at) ?? [now]));
    const card = "card" in r ? r.card : undefined;
    const send = card
      ? await deps.adapter.sendCards(psid, [card], lastCustomerAt)
      : await deps.adapter.sendText(psid, reply.text, lastCustomerAt);
    return { engine, action: send.ok ? r.action : `${r.action}_send_${send.error}`, send, conversationId: convId };
  }
  const text = ev.kind === "postback" ? (ev.postbackPayload ?? ev.text ?? "") :
    ev.text ?? (ev.attachments.length ? `[${ev.attachments.map((a) => a.type).join(", ")} attachment — unsupported type, human will check]` : "");
  if (!text) return { engine, action: "ignored_empty", conversationId: convId };
  engine = receiveMessage(engine, convId, text, now);
  let lead: LeadRecord | undefined;
  if (channel.salesLeads && /price|dam|order|দাম|কিনতে/i.test(text)) {
    lead = commentLeadRecord({ pageId: ev.pageId, senderId: psid, text }, now);
    deps.onLead?.(lead);
  }
  if (!channel.memory) {
    // Memory OFF: prior turns are dropped; only the pending batch is answered.
    engine = { ...engine, conversations: engine.conversations.map((c) => c.id === convId
      ? { ...c, messages: c.messages.filter((m) => c.pendingIds.includes(m.id)) } : c) };
  }
  if (!deps.flushNow) return { engine, action: "batched_15s", conversationId: convId, lead, channel };

  const before = engine.conversations.find((c) => c.id === convId)?.messages.length ?? 0;
  engine = flushBatch(engine, brain, convId, now, { origin: deps.origin });
  const conv = engine.conversations.find((c) => c.id === convId);
  const replies = conv?.messages.slice(before).filter((m) => m.from === "cbot") ?? [];
  if (!replies.length) return { engine, action: "no_reply_stopped_or_human", conversationId: convId };
  const lastCustomerAt = Math.max(...(conv?.messages.filter((m) => m.from === "customer").map((m) => m.at) ?? [now]));
  let send: SendResult | undefined;
  for (const reply of replies) {
    send = reply.outbound
      ? await deps.adapter.sendOutbound(psid, reply.outbound, lastCustomerAt)
      : await deps.adapter.sendText(psid, reply.text, lastCustomerAt);
    if (!send.ok) break;
    if (reply.outbound?.kind === "media") { /* caption handled in adapter */ }
  }
  return { engine, action: send?.ok ? "replied" : `reply_${send?.error}`, send, conversationId: convId, lead, channel };
}

/** Process-lifetime server store (until DB phase). Explicitly not durable. */
export const serverStore: { engine: EngineState; dedupe: Dedupe; timers: Map<string, ReturnType<typeof setTimeout>>;
  channelStore: ChannelStore; postRules: PostRuleStore; leads: LeadRecord[] } = {
  engine: emptyEngine(), dedupe: new Dedupe(), timers: new Map(),
  channelStore: {}, postRules: {}, leads: [],
};

/** Verify Meta signed_request (data-deletion callback). Fail closed. */
export function verifySignedRequest(signed: string, appSecret?: string): { userId: string } | null {
  if (!appSecret || !signed.includes(".")) return null;
  const [sig, payload] = signed.split(".", 2);
  const expected = createHmac("sha256", appSecret).update(payload).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    if (data.algorithm !== "HMAC-SHA256" || typeof data.user_id !== "string" || !data.user_id) return null;
    return { userId: data.user_id };
  } catch { return null; }
}
