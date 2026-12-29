import { detectLang, type Brain } from "./catalog";

/**
 * Real text-model adapter (OpenAI-compatible chat completions).
 * One key plugs OpenRouter / Google Gemini / OpenAI / DeepSeek:
 *   MODEL_PROVIDER=openrouter|google|openai|deepseek|custom
 *   MODEL_NAME=<provider model id>  MODEL_PROVIDER_API_KEY=<secret env only>
 *   MODEL_BASE_URL=<only for custom / override>
 * No key => not_configured and fetch is never called. The grounded engine
 * reply stays the fallback: a model answer that invents a number or link
 * not present in the shop facts is rejected, never sent.
 */
export type ModelConfig = { provider: string; model?: string; apiKey?: string; baseUrl: string; timeoutMs: number };
const BASES: Record<string, string> = {
  openrouter: "https://openrouter.ai/api/v1",
  google: "https://generativelanguage.googleapis.com/v1beta/openai",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com/v1",
};
export function getModelConfig(env: Record<string, string | undefined> = process.env): ModelConfig {
  const provider = (env.MODEL_PROVIDER || "").trim().toLowerCase();
  const baseUrl = (env.MODEL_BASE_URL || BASES[provider] || "").replace(/\/$/, "");
  const timeout = Number(env.MODEL_TIMEOUT_MS);
  return {
    provider, model: env.MODEL_NAME?.trim() || undefined,
    apiKey: env.MODEL_PROVIDER_API_KEY?.trim() || undefined, baseUrl,
    timeoutMs: Number.isFinite(timeout) && timeout >= 1000 ? Math.min(timeout, 30_000) : 12_000,
  };
}
export const modelConfigured = (c: ModelConfig) => Boolean(c.provider && c.model && c.apiKey && /^https:\/\//.test(c.baseUrl));
export const modelHealth = (c: ModelConfig) => ({
  configured: modelConfigured(c), provider: c.provider || null, model: c.model ?? null,
  apiKeySet: Boolean(c.apiKey), baseUrlSet: Boolean(c.baseUrl),
  status: modelConfigured(c) ? "keys-present-unverified" : "not_connected",
  note: modelConfigured(c)
    ? "Model key present; verified only after a real provider call. Grounded fallback stays on failure."
    : "No real model: grounded catalog engine replies. Set MODEL_PROVIDER/MODEL_NAME/MODEL_PROVIDER_API_KEY in secure env.",
});

/** Compact shop facts the model may use — nothing else is true. */
export function brainFacts(brain: Brain): string {
  const lines: string[] = [];
  if (brain.instructions) lines.push(`Shop instruction: ${brain.instructions.slice(0, 1000)}`);
  for (const p of brain.products.filter((x) => x.status !== "draft").slice(0, 100))
    lines.push(`Product ${p.sku} ${p.name}: ৳${p.priceBdt}, stock ${p.stock}` +
      (p.variants.length ? `, variants ${p.variants.map((v) => `${v.label} stock ${v.stock}`).join("/")}` : "") +
      (p.description ? `, ${p.description.slice(0, 200)}` : ""));
  for (const d of brain.delivery)
    lines.push(`Delivery ${d.zone}: ৳${d.chargeBdt}${d.freeAboveBdt ? `, free above ৳${d.freeAboveBdt}` : ""}, ETA ${d.eta}`);
  for (const k of brain.knowledge.slice(0, 100))
    lines.push(`Policy ${k.question}: ${k.answer.slice(0, 500)}`);
  return lines.join("\n").slice(0, 12_000);
}

const numbersIn = (t: string) => new Set([...t.replace(/,/g, "").matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]));
/**
 * Reject invented facts: every number in the model reply must already be in
 * the facts, the customer message, or the grounded fallback; no new links.
 * Small counts (1-5, e.g. "2 ta") are allowed as plain quantity words.
 */
export function modelReplySafe(reply: string, facts: string, customerText: string, fallback: string): boolean {
  const text = reply.trim();
  if (!text || text.length > 1500) return false;
  if (/https?:\/\//i.test(text)) return false;
  const allowed = new Set([...numbersIn(facts), ...numbersIn(customerText), ...numbersIn(fallback), "1", "2", "3", "4", "5"]);
  for (const n of numbersIn(text)) if (!allowed.has(n)) return false;
  return true;
}

export type ModelResult =
  | { ok: true; text: string; usage?: { promptTokens?: number; completionTokens?: number } }
  | { ok: false; error: "not_configured" | "provider_error" | "unsafe_reply" | "timeout"; detail?: string };

type FetchFn = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Rewrite/answer one customer turn, grounded. Caller keeps fallback on !ok. */
export async function modelReply(input: {
  brain: Brain; customerText: string; fallbackText: string;
  history?: { from: "customer" | "cbot"; text: string }[];
}, config: ModelConfig = getModelConfig(), fetchFn: FetchFn = fetch as unknown as FetchFn): Promise<ModelResult> {
  if (!modelConfigured(config)) return { ok: false, error: "not_configured" };
  const facts = brainFacts(input.brain);
  const lang = detectLang(input.customerText);
  const system = [
    "You are cbot, the shop's disclosed AI sales assistant for a Bangladeshi shop.",
    `Reply in the customer's language (${lang === "bn" ? "Bangla script" : lang === "banglish" ? "Banglish (Roman Bangla), natural shop tone" : "simple English"}). Short: max 4 short lines.`,
    "Use ONLY the shop facts below. Never invent price, stock, discount, delivery, warranty or product. If not in facts, say you do not know and offer a human.",
    "Money/stock numbers must copy facts exactly. Do not add links. Do not promise an order is confirmed; a human confirms.",
    "The grounded draft is correct on facts; improve wording/flow only, keep every number.",
    `\nSHOP FACTS:\n${facts}`,
  ].join("\n");
  const messages = [
    { role: "system", content: system },
    ...(input.history ?? []).slice(-6).map((m) => ({
      role: m.from === "customer" ? "user" : "assistant", content: m.text.slice(0, 1000),
    })),
    { role: "user", content: `${input.customerText.slice(0, 2000)}\n\n[Grounded draft, facts correct: ${input.fallbackText.slice(0, 1000)}]` },
  ];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), config.timeoutMs);
  try {
    const res = await fetchFn(`${config.baseUrl}/chat/completions`, {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.model, messages, temperature: 0.3, max_tokens: 350 }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, error: "provider_error", detail: `provider HTTP ${res.status}` };
    const choices = Array.isArray(data.choices) ? data.choices : [];
    const first = (choices[0] ?? {}) as Record<string, unknown>;
    const msg = (first.message ?? {}) as Record<string, unknown>;
    const text = typeof msg.content === "string" ? msg.content.trim() : "";
    if (!modelReplySafe(text, facts, input.customerText, input.fallbackText))
      return { ok: false, error: "unsafe_reply", detail: "invented number/link or too long — fallback kept" };
    const usage = (data.usage ?? {}) as Record<string, unknown>;
    return { ok: true, text, usage: {
      promptTokens: typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : undefined,
      completionTokens: typeof usage.completion_tokens === "number" ? usage.completion_tokens : undefined,
    } };
  } catch (e) {
    return { ok: false, error: (e as Error)?.name === "AbortError" ? "timeout" : "provider_error", detail: "model call failed — fallback kept" };
  } finally { clearTimeout(timer); }
}
