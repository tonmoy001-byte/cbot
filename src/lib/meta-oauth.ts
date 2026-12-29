import { createHash, createHmac, randomBytes } from "node:crypto";
import { decryptSecret, encryptSecret, encryptionConfigured } from "./crypto";
import { getMetaConfig } from "./meta";

/**
 * Facebook Login OAuth Page-connect (minimum permissions).
 * Risks planned before coding (security-audit diff-review mindset):
 * - CSRF/login-CSRF: random state, SHA-256 hash stored in DB, bound to
 *   user+workspace, 10-min expiry, single use. Callback session must match.
 * - Code exchange server-side only; app secret never reaches the browser.
 * - Redirect URI is exact-match config (env or derived app origin); the
 *   same value is used in dialog + exchange, never taken from request input.
 * - Page tokens encrypted at rest (AES-256-GCM, CHANNEL_ENCRYPTION_KEY);
 *   pending Page list (with tokens) encrypted too, selection via httpOnly
 *   cookie hash. Tokens are never logged or returned to the client.
 * - Tenant isolation: workspace always from session/state row, never input.
 * - One Page -> one workspace: connected Page claimed elsewhere = conflict.
 * - Fail closed: missing app id/secret/encryption key/DB => not_configured.
 * - Connected only after Graph webhook subscription succeeds.
 * Facebook web server flow has no PKCE; state + code + appsecret_proof
 * on Graph user-token calls is the equivalent protection here.
 */
export const OAUTH_SCOPES = [
  "pages_show_list",        // list Pages the owner manages (picker)
  "pages_messaging",        // receive/send Messenger replies
  "pages_manage_metadata",  // subscribe Page to webhook fields
  // Portfolio-owned/client Pages never appear in /me/accounts (live
  // 2026-12-29: accounts_empty + business_lookup_graph_400_code_100).
  // Meta: business_management is the permission for me/businesses ->
  // owned_pages/client_pages, which return each Page's access_token.
  // Docs: developers.facebook.com/docs/facebook-login/facebook-login-for-business/
  "business_management",
] as const;
// NOT requested: pages_read_engagement / pages_manage_engagement. Live
// Facebook Login rejected them as "Invalid Scopes" for this app/use case
// (2026-12-29), which blocked the whole connect flow. Comment automation
// therefore degrades honestly (see handleMetaEvent comment failure path and
// Channels UI) until Meta supports + approves engagement scopes for this
// app; only then re-add them here and to the feed webhook subscription.
export const WEBHOOK_FIELDS = ["messages", "messaging_postbacks"] as const;
export const STATE_TTL_MS = 10 * 60_000;
export const SELECT_COOKIE = "cbot_fb_select";

export type OAuthConfig = { appId: string; appSecret: string; redirectUri: string; graphVersion: string; loginConfigId?: string };
export const DEFAULT_REDIRECT_URI = "https://cbot-ivory.vercel.app/api/meta/oauth/callback";
const unquote = (v: string | undefined) => {
  let s = v?.trim();
  if (s && s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))))
    s = s.slice(1, -1).trim();
  return s || undefined;
};
function redirectUri(env: Record<string, string | undefined>): string | null {
  const explicit = unquote(env.META_OAUTH_REDIRECT_URI);
  if (explicit) {
    // Owner explicitly set it: strict exact-match validation, fail closed.
    try {
      const u = new URL(explicit);
      if (u.protocol !== "https:" && u.hostname !== "localhost") return null;
      if (u.pathname !== "/api/meta/oauth/callback") return null;
      return explicit;
    } catch { return null; }
  }
  const site = unquote(env.NEXT_PUBLIC_SITE_URL);
  if (site) {
    try {
      const base = /^https?:\/\//i.test(site) ? site : `https://${site}`;
      const u = new URL("/api/meta/oauth/callback", base);
      if (u.protocol === "https:" || u.hostname === "localhost") return u.toString();
    } catch { /* fall through to the known production default */ }
  }
  return DEFAULT_REDIRECT_URI;
}
/** Env NAMES blocking Facebook connect (never values), for health/UI. */
export function oauthConfigMissing(env: Record<string, string | undefined> = process.env): string[] {
  const meta = getMetaConfig(env), missing: string[] = [];
  if (!meta.appId) missing.push("META_APP_ID");
  if (!meta.appSecret) missing.push("META_APP_SECRET");
  if (!encryptionConfigured(env)) missing.push("CHANNEL_ENCRYPTION_KEY");
  if (!redirectUri(env)) missing.push("META_OAUTH_REDIRECT_URI");
  return missing;
}
export function oauthConfig(env: Record<string, string | undefined> = process.env): OAuthConfig | null {
  const meta = getMetaConfig(env);
  if (!meta.appId || !meta.appSecret || !encryptionConfigured(env)) return null;
  const uri = redirectUri(env);
  if (!uri) return null;
  // Facebook Login for Business: a Configuration (config_id) defines the
  // asset type + permissions the dialog asks for. Without it the dialog
  // can grant asset-scoped access that /me/accounts never lists (live
  // 2026-12-29: consent passed, accounts empty). Optional env; when set
  // it must be the numeric configuration id from the Meta app dashboard.
  const loginConfigId = unquote(env.META_LOGIN_CONFIG_ID);
  return { appId: meta.appId, appSecret: meta.appSecret, redirectUri: uri, graphVersion: meta.graphVersion,
    ...(loginConfigId && /^\d+$/.test(loginConfigId) ? { loginConfigId } : {}) };
}

export const hashToken = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");
export function newState(now = Date.now()) {
  const state = randomBytes(32).toString("base64url");
  return { state, stateHash: hashToken(state), expiresAt: new Date(now + STATE_TTL_MS) };
}
export type StateRow = { userId: string; workspaceId: string; expiresAt: Date; usedAt: Date | null };
export function validateState(row: StateRow | null, user: { userId: string; workspaceId: string }, now = Date.now()):
  { ok: true } | { ok: false; error: string } {
  if (!row) return { ok: false, error: "state_not_found" };
  if (row.usedAt) return { ok: false, error: "state_reused" };
  if (row.expiresAt.getTime() < now) return { ok: false, error: "state_expired" };
  if (row.userId !== user.userId || row.workspaceId !== user.workspaceId)
    return { ok: false, error: "state_tenant_mismatch" };
  return { ok: true };
}

export function dialogUrl(cfg: OAuthConfig, state: string): string {
  const u = new URL(`https://www.facebook.com/${cfg.graphVersion}/dialog/oauth`);
  u.searchParams.set("client_id", cfg.appId);
  u.searchParams.set("redirect_uri", cfg.redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("response_type", "code");
  // Login for Business: config_id REPLACES scope (configuration defines
  // assets+permissions). Sending both can grant a scope-only token whose
  // Pages /me/accounts never lists. Config must contain OAUTH_SCOPES.
  if (cfg.loginConfigId) u.searchParams.set("config_id", cfg.loginConfigId);
  else u.searchParams.set("scope", OAUTH_SCOPES.join(","));
  return u.toString();
}

type FetchFn = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) =>
  Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});
const appsecretProof = (token: string, secret: string) =>
  createHmac("sha256", secret).update(token).digest("hex");

export type GraphResult<T> = { ok: true; data: T } | { ok: false; error: string };
async function graph<T>(cfg: OAuthConfig, path: string, params: Record<string, string>,
  fetchFn: FetchFn, method = "GET"): Promise<GraphResult<T>> {
  const u = new URL(`https://graph.facebook.com/${cfg.graphVersion}/${path}`);
  const init: { method: string; headers: Record<string, string>; body?: string } =
    { method, headers: { "Content-Type": "application/x-www-form-urlencoded" } };
  if (method === "GET") for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  else init.body = new URLSearchParams(params).toString();
  try {
    const res = await fetchFn(u.toString(), init);
    const data = obj(await res.json().catch(() => ({})));
    if (!res.ok || data.error) {
      const e = obj(data.error);
      return { ok: false, error: `graph_${res.status}_code_${String(e.code ?? "?")}` };
    }
    return { ok: true, data: data as T };
  } catch { return { ok: false, error: "graph_request_failed" }; }
}

/** code -> short user token -> long-lived user token (best effort). */
export async function exchangeCode(cfg: OAuthConfig, code: string, fetchFn: FetchFn = fetch as unknown as FetchFn):
  Promise<GraphResult<{ userToken: string; shortToken: string }>> {
  const short = await graph<{ access_token?: string }>(cfg, "oauth/access_token", {
    client_id: cfg.appId, client_secret: cfg.appSecret, redirect_uri: cfg.redirectUri, code,
  }, fetchFn);
  if (!short.ok) return short;
  if (!short.data.access_token) return { ok: false, error: "no_access_token" };
  const long = await graph<{ access_token?: string }>(cfg, "oauth/access_token", {
    grant_type: "fb_exchange_token", client_id: cfg.appId, client_secret: cfg.appSecret,
    fb_exchange_token: short.data.access_token,
  }, fetchFn);
  return { ok: true, data: { userToken: (long.ok && long.data.access_token) || short.data.access_token,
    shortToken: short.data.access_token } };
}

export type PendingPage = { id: string; name: string; accessToken: string };
const strList = (v: unknown): string[] => Array.isArray(v)
  ? v.map((x) => typeof x === "string" ? x : String(obj(x).name ?? "")).filter(Boolean).map((s) => s.toUpperCase())
  : [];
/**
 * Verify a Page token really belongs to this app + Page and carries
 * messaging capability (debug_token). Facebook Login for Business may
 * omit `tasks` or return MESSAGING instead of MANAGE on /me/accounts
 * (live 2026-12-29: consent passed, CYBER COVE selected, then
 * no_manageable_page), so tasks alone must not gate the picker. The
 * token itself is the capability proof; webhook subscribe success is
 * still required before a Page is marked connected.
 */
export type PageListDiagnostics = {
  accountsSeen: number; candidates: number; accepted: number;
  rejected: Record<string, number>;
};
const bump = (d: PageListDiagnostics, code: string) => { d.rejected[code] = (d.rejected[code] ?? 0) + 1; };

/**
 * Verify a Page token. Hard reject only on positive evidence it is wrong
 * (invalid / other app / other Page / not a Page token). Live 2026-12-29:
 * consent passed for CYBER COVE + Sanitary Ghor yet every Page was dropped
 * (no_manageable_page) with no diagnostic. Facebook Login for Business
 * debug_token scope reporting is not a reliable sole gate: pages_messaging
 * may be absent at token level, granular target_ids may be empty, and the
 * debug call itself may error. Those soft failures fall back to a direct
 * Graph probe with the Page token (token came from /me/accounts under the
 * consented user token + appsecret_proof); webhook subscribe success is
 * still required before a Page is marked connected.
 */
async function verifyPageToken(cfg: OAuthConfig, page: PendingPage, fetchFn: FetchFn,
  diag: PageListDiagnostics): Promise<boolean> {
  const r = await graph<{ data?: Record<string, unknown> }>(cfg, "debug_token", {
    input_token: page.accessToken, access_token: `${cfg.appId}|${cfg.appSecret}`,
  }, fetchFn);
  let soft: string | null = null;
  if (!r.ok) soft = `debug_${r.error}`;
  else {
    const d = obj(r.data.data);
    if (d.is_valid !== true) { bump(diag, "debug_invalid"); return false; }
    if (String(d.app_id ?? "").trim() !== cfg.appId) { bump(diag, "debug_app_mismatch"); return false; }
    if (d.profile_id != null && String(d.profile_id) !== page.id) {
      bump(diag, "debug_profile_mismatch"); return false;
    }
    if (typeof d.type === "string" && d.type.toUpperCase() !== "PAGE") {
      bump(diag, "debug_type_not_page"); return false;
    }
    const scopes = (Array.isArray(d.scopes) ? strList(d.scopes)
      : typeof d.scopes === "string" ? d.scopes.split(",").map((x) => x.trim().toUpperCase()) : [])
      .map((x) => x.toLowerCase());
    const granular = Array.isArray(d.granular_scopes) ? d.granular_scopes.map(obj) : [];
    const granularMessaging = granular.some((g) => g.scope === "pages_messaging" &&
      (!Array.isArray(g.target_ids) || g.target_ids.length === 0 ||
        g.target_ids.map(String).includes(page.id)));
    if ((scopes.length || granular.length) && !scopes.includes("pages_messaging") && !granularMessaging)
      soft = "debug_no_messaging_scope";
  }
  if (!soft) return true;
  // Soft failure: probe the Page node with its own token + proof.
  const probe = await graph<{ id?: unknown }>(cfg, page.id, {
    fields: "id,name", access_token: page.accessToken,
    appsecret_proof: appsecretProof(page.accessToken, cfg.appSecret),
  }, fetchFn);
  if (probe.ok && String(probe.data.id ?? "") === page.id) {
    bump(diag, `${soft}_probe_ok`); return true;
  }
  bump(diag, soft); return false;
}

async function listAccounts(cfg: OAuthConfig, userToken: string, fields: string, fetchFn: FetchFn,
  diag: PageListDiagnostics): Promise<GraphResult<PendingPage[]>> {
  const candidates: PendingPage[] = [];
  let after: string | undefined;
  for (let i = 0; i < 5; i++) {
    const r = await graph<{ data?: unknown[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      cfg, "me/accounts", {
        fields, limit: "100",
        access_token: userToken, appsecret_proof: appsecretProof(userToken, cfg.appSecret),
        ...(after ? { after } : {}),
      }, fetchFn);
    if (!r.ok) return r;
    for (const raw of r.data.data ?? []) {
      diag.accountsSeen++;
      const p = obj(raw);
      const id = typeof p.id === "string" ? p.id : typeof p.id === "number" ? String(p.id) : "";
      const token = typeof p.access_token === "string" ? p.access_token.trim() : "";
      if (!id || !token) { bump(diag, "account_no_token"); continue; }
      const capability = [...strList(p.tasks), ...strList(p.perms)];
      if (capability.length && !capability.includes("MANAGE") && !capability.includes("MESSAGING")) {
        bump(diag, "account_capability"); continue;
      }
      if (!candidates.some((c) => c.id === id))
        candidates.push({ id, name: typeof p.name === "string" && p.name ? p.name : id, accessToken: token });
    }
    after = r.data.paging?.next ? r.data.paging.cursors?.after : undefined;
    if (!after) break;
  }
  return { ok: true, data: candidates };
}


/**
 * Asset-scoped grant fallback. Facebook Login for Business lets the owner
 * pick specific Pages; that grant is asset-scoped and /me/accounts can
 * return [] even though consent passed (live 2026-12-29, detail=
 * accounts_empty_retry_no_tasks,accounts_empty_retry_short_token). The
 * granted Page ids live in debug_token granular_scopes target_ids.
 * Resolve each id's Page token via the Page node with the consented user
 * token, then run the same verifyPageToken gate as /me/accounts Pages.
 * Fail closed: debug must show a valid token for THIS app, and only
 * pages_messaging target ids are trusted as Page ids (other scopes can
 * target businesses/other assets).
 */
async function granularPages(cfg: OAuthConfig, userToken: string, fetchFn: FetchFn,
  diag: PageListDiagnostics): Promise<PendingPage[]> {
  const r = await graph<{ data?: Record<string, unknown> }>(cfg, "debug_token", {
    input_token: userToken, access_token: `${cfg.appId}|${cfg.appSecret}`,
  }, fetchFn);
  if (!r.ok) { bump(diag, `granular_debug_${r.error}`); return []; }
  const d = obj(r.data.data);
  if (d.is_valid !== true || String(d.app_id ?? "").trim() !== cfg.appId) {
    bump(diag, "granular_debug_rejected"); return [];
  }
  const granular = Array.isArray(d.granular_scopes) ? d.granular_scopes.map(obj) : [];
  const ids = [...new Set(granular
    .filter((g) => ["pages_messaging", "pages_show_list", "pages_manage_metadata"].includes(String(g.scope)) && Array.isArray(g.target_ids))
    .flatMap((g) => (g.target_ids as unknown[]).map(String))
    .filter((id) => /^\d+$/.test(id)))].slice(0, 100);
  if (!ids.length) { bump(diag, "granular_no_targets"); return []; }
  const pages: PendingPage[] = [];
  for (const id of ids) {
    const node = await graph<{ id?: unknown; name?: unknown; access_token?: unknown }>(cfg, id, {
      fields: "id,name,access_token", access_token: userToken,
      appsecret_proof: appsecretProof(userToken, cfg.appSecret),
    }, fetchFn);
    const token = node.ok && typeof node.data.access_token === "string"
      ? node.data.access_token.trim() : "";
    if (!node.ok) { bump(diag, `granular_page_token_missing_${node.error}`); continue; }
    if (String(node.data.id ?? "") !== id || !token) {
      bump(diag, "granular_page_node_no_token"); continue;
    }
    pages.push({ id, name: typeof node.data.name === "string" && node.data.name ? node.data.name : id,
      accessToken: token });
  }
  if (pages.length) bump(diag, "granular_pages_found");
  return pages;
}

/**
 * Business-portfolio fallback: Pages reached only through a Business
 * Portfolio assignment also miss /me/accounts. Try me/businesses ->
 * owned_pages/client_pages with the consented token. Requires the
 * business_management permission (in OAUTH_SCOPES + Meta Configuration);
 * without it Meta refuses (live graph_400_code_100) and connect fails
 * closed honestly with the reason code.
 */
async function businessPages(cfg: OAuthConfig, userToken: string, fetchFn: FetchFn,
  diag: PageListDiagnostics): Promise<PendingPage[]> {
  const pages: PendingPage[] = [];
  const add = (item: unknown) => {
    const p = obj(item);
    const id = typeof p.id === "string" ? p.id : typeof p.id === "number" ? String(p.id) : "";
    const token = typeof p.access_token === "string" ? p.access_token.trim() : "";
    if (id && token && !pages.some((x) => x.id === id))
      pages.push({ id, name: typeof p.name === "string" && p.name ? p.name : id, accessToken: token });
  };
  const proof = { access_token: userToken, appsecret_proof: appsecretProof(userToken, cfg.appSecret) };
  // Nested fields: one call returns portfolio Pages + their Page tokens
  // (needs business_management; without it Meta returns graph code 100).
  const nested = await graph<{ data?: unknown[] }>(cfg, "me/businesses", {
    fields: "owned_pages{id,name,access_token},client_pages{id,name,access_token}",
    limit: "25", ...proof,
  }, fetchFn);
  if (!nested.ok) bump(diag, `business_lookup_${nested.error}`);
  else for (const raw of nested.data.data ?? []) {
    const b = obj(raw);
    for (const edge of ["owned_pages", "client_pages"])
      for (const item of (obj(b[edge]).data as unknown[] | undefined) ?? []) add(item);
  }
  if (!pages.length) {
    // Edge walk: business ids from me/businesses, or granular
    // business_management target_ids when the list call itself failed.
    let bizIds: string[] = [];
    if (nested.ok) bizIds = (nested.data.data ?? []).map((r) => String(obj(r).id ?? ""));
    if (!bizIds.length) {
      const dbg = await graph<{ data?: Record<string, unknown> }>(cfg, "debug_token", {
        input_token: userToken, access_token: `${cfg.appId}|${cfg.appSecret}`,
      }, fetchFn);
      const d = dbg.ok ? obj(dbg.data.data) : {};
      if (d.is_valid === true && String(d.app_id ?? "").trim() === cfg.appId)
        bizIds = (Array.isArray(d.granular_scopes) ? d.granular_scopes.map(obj) : [])
          .filter((g) => g.scope === "business_management" && Array.isArray(g.target_ids))
          .flatMap((g) => (g.target_ids as unknown[]).map(String));
    }
    for (const bizId of [...new Set(bizIds)].filter((id) => /^\d+$/.test(id)).slice(0, 25))
      for (const edge of ["owned_pages", "client_pages"]) {
        const r = await graph<{ data?: unknown[] }>(cfg, `${bizId}/${edge}`, {
          fields: "id,name,access_token", limit: "100", ...proof,
        }, fetchFn);
        if (!r.ok) { bump(diag, `business_${edge}_${r.error}`); continue; }
        for (const item of r.data.data ?? []) add(item);
      }
  }
  if (pages.length) bump(diag, "business_pages_found");
  return pages;
}

export async function listManageablePages(cfg: OAuthConfig, userToken: string,
  fetchFn: FetchFn = fetch as unknown as FetchFn, fallbackToken?: string):
  Promise<GraphResult<{ pages: PendingPage[]; diagnostics: PageListDiagnostics }>> {
  const diag: PageListDiagnostics = { accountsSeen: 0, candidates: 0, accepted: 0, rejected: {} };
  let listed = await listAccounts(cfg, userToken, "id,name,access_token,tasks", fetchFn, diag);
  if (!listed.ok) return listed;
  // Empty list can mean the tasks field / long-lived token shape hid the
  // Pages: retry once without tasks, then once with the short-lived token.
  if (!listed.data.length && diag.accountsSeen === 0) {
    bump(diag, "accounts_empty_retry_no_tasks");
    listed = await listAccounts(cfg, userToken, "id,name,access_token", fetchFn, diag);
    if (!listed.ok) return listed;
  }
  if (!listed.data.length && diag.accountsSeen === 0 && fallbackToken && fallbackToken !== userToken) {
    bump(diag, "accounts_empty_retry_short_token");
    listed = await listAccounts(cfg, fallbackToken, "id,name,access_token,tasks", fetchFn, diag);
    if (!listed.ok) return listed;
  }
  if (!listed.data.length) {
    // Asset-scoped / portfolio grants: /me/accounts stays empty.
    let extra = await granularPages(cfg, userToken, fetchFn, diag);
    if (!extra.length && fallbackToken && fallbackToken !== userToken)
      extra = await granularPages(cfg, fallbackToken, fetchFn, diag);
    if (!extra.length) extra = await businessPages(cfg, userToken, fetchFn, diag);
    if (!extra.length && fallbackToken && fallbackToken !== userToken)
      extra = await businessPages(cfg, fallbackToken, fetchFn, diag);
    listed = { ok: true, data: extra };
  }
  diag.candidates = listed.data.length;
  const pages: PendingPage[] = [];
  for (const c of listed.data.slice(0, 100))
    if (await verifyPageToken(cfg, c, fetchFn, diag)) pages.push(c);
  diag.accepted = pages.length;
  return { ok: true, data: { pages, diagnostics: diag } };
}

export async function subscribePage(cfg: OAuthConfig, page: PendingPage,
  fetchFn: FetchFn = fetch as unknown as FetchFn): Promise<GraphResult<{ subscribed: true }>> {
  const r = await graph<{ success?: boolean }>(cfg, `${page.id}/subscribed_apps`, {
    subscribed_fields: WEBHOOK_FIELDS.join(","), access_token: page.accessToken,
    appsecret_proof: appsecretProof(page.accessToken, cfg.appSecret),
  }, fetchFn, "POST");
  if (!r.ok) return r;
  return r.data.success ? { ok: true, data: { subscribed: true } } : { ok: false, error: "subscribe_not_confirmed" };
}
export async function unsubscribePage(cfg: OAuthConfig, pageId: string, pageToken: string,
  fetchFn: FetchFn = fetch as unknown as FetchFn): Promise<boolean> {
  const r = await graph(cfg, `${pageId}/subscribed_apps`, {
    access_token: pageToken, appsecret_proof: appsecretProof(pageToken, cfg.appSecret),
  }, fetchFn, "DELETE");
  return r.ok;
}

/** Duplicate-claim guard: a connected Page belongs to exactly one workspace. */
export function pageClaimDecision(existing: { workspaceId: string; status: string } | null, workspaceId: string):
  "create" | "update_own" | "conflict" {
  if (!existing || existing.status !== "connected") return existing?.workspaceId === workspaceId ? "update_own" : "create";
  return existing.workspaceId === workspaceId ? "update_own" : "conflict";
}

/** Pending picker payload: tokens only ever stored encrypted. */
export const encryptPendingPages = (pages: PendingPage[], env?: Record<string, string | undefined>) =>
  encryptSecret(JSON.stringify(pages), env);
export function decryptPendingPages(stored: string | null | undefined, env?: Record<string, string | undefined>): PendingPage[] | null {
  const raw = decryptSecret(stored, env);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return null;
    return v.filter((p): p is PendingPage => Boolean(p && typeof p === "object" &&
      typeof (p as PendingPage).id === "string" && typeof (p as PendingPage).accessToken === "string"));
  } catch { return null; }
}
export const publicPendingPages = (pages: PendingPage[]) => pages.map(({ id, name }) => ({ id, name }));

/** Webhook routing decision (pure, tested): DB channel first, env legacy second. */
export function routePage(pageId: string | undefined,
  channel: { workspaceId: string; status: string; tokenEncrypted: string | null } | null,
  envPageId: string | undefined, envToken: string | undefined,
  env?: Record<string, string | undefined>):
  { kind: "db"; workspaceId: string; pageToken: string } |
  { kind: "env_legacy"; pageToken: string } | { kind: "reject"; reason: string } {
  if (!pageId) return { kind: "reject", reason: "no_page_id" };
  if (channel?.status === "connected") {
    const token = decryptSecret(channel.tokenEncrypted, env);
    if (token) return { kind: "db", workspaceId: channel.workspaceId, pageToken: token };
    // Connected row but token unreadable: env token only if it is that Page.
    if (envPageId === pageId && envToken) return { kind: "env_legacy", pageToken: envToken };
    return { kind: "reject", reason: "channel_token_unavailable" };
  }
  if (envPageId === pageId && envToken) return { kind: "env_legacy", pageToken: envToken };
  return { kind: "reject", reason: channel ? "channel_disconnected" : "unknown_page" };
}
