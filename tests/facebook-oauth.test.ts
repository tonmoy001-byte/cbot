import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  OAUTH_SCOPES, decryptPendingPages, dialogUrl, encryptPendingPages, exchangeCode,
  hashToken, listManageablePages, newState, oauthConfig, oauthConfigMissing, pageClaimDecision,
  publicPendingPages, routePage, subscribePage, validateState,
} from "../src/lib/meta-oauth";
import { encryptSecret } from "../src/lib/crypto";

const KEY = randomBytes(32).toString("base64");
const env = { META_APP_ID: "123", META_APP_SECRET: "secret", CHANNEL_ENCRYPTION_KEY: KEY };
const cfg = oauthConfig(env)!;

test("oauth config fail-closed and exact redirect", () => {
  assert.equal(oauthConfig({}), null);
  assert.equal(oauthConfig({ META_APP_ID: "1", META_APP_SECRET: "s" }), null); // no encryption key
  assert.equal(cfg.redirectUri, "https://cbot-ivory.vercel.app/api/meta/oauth/callback");
  assert.equal(oauthConfig({ ...env, META_OAUTH_REDIRECT_URI: "https://evil.example/cb" }), null);
  assert.equal(oauthConfig({ ...env, META_OAUTH_REDIRECT_URI: "http://cbot-ivory.vercel.app/api/meta/oauth/callback" }), null);
});

test("existing Vercel env works: strong non-base64 key, FB aliases, schemeless site", () => {
  // Generated random-string key (not 32-byte base64) previously closed the gate.
  const strong = { META_APP_ID: " 123 ", META_APP_SECRET: '"secret"',
    CHANNEL_ENCRYPTION_KEY: "Generated-Random-Key-0123456789abcdef" };
  assert.equal(oauthConfig(strong)?.appId, "123");
  assert.deepEqual(oauthConfigMissing(strong), []);
  const stored = encryptPendingPages([{ id: "1", name: "S", accessToken: "t" }], strong)!;
  assert.equal(decryptPendingPages(stored, strong)?.[0].accessToken, "t");
  // Short key still fail-closed, named in diagnostics.
  assert.deepEqual(oauthConfigMissing({ ...strong, CHANNEL_ENCRYPTION_KEY: "short" }),
    ["CHANNEL_ENCRYPTION_KEY"]);
  // Earlier FB_* env names still accepted.
  assert.equal(oauthConfig({ FB_APP_ID: "9", FB_APP_SECRET: "s", CHANNEL_ENCRYPTION_KEY: KEY })?.appId, "9");
  // Schemeless / invalid NEXT_PUBLIC_SITE_URL no longer blocks connect.
  assert.equal(oauthConfig({ ...env, NEXT_PUBLIC_SITE_URL: "cbot-ivory.vercel.app" })?.redirectUri,
    "https://cbot-ivory.vercel.app/api/meta/oauth/callback");
  assert.equal(oauthConfig({ ...env, NEXT_PUBLIC_SITE_URL: "not a url" })?.redirectUri,
    "https://cbot-ivory.vercel.app/api/meta/oauth/callback");
  assert.deepEqual(oauthConfigMissing({}), ["META_APP_ID", "META_APP_SECRET", "CHANNEL_ENCRYPTION_KEY"]);
});

test("dialog requests minimum scopes only, no business/instagram", () => {
  const u = new URL(dialogUrl(cfg, "state123"));
  assert.equal(u.searchParams.get("state"), "state123");
  assert.equal(u.searchParams.get("redirect_uri"), cfg.redirectUri);
  const scope = u.searchParams.get("scope")!;
  // Exact list: engagement scopes were rejected live as Invalid Scopes.
  assert.deepEqual(scope.split(","),
    ["pages_show_list", "pages_messaging", "pages_manage_metadata"]);
  assert.deepEqual([...OAUTH_SCOPES], scope.split(","));
  assert.ok(!/business|instagram|publish|ads|email|engagement/.test(scope));
});

test("state is hashed, expiring, single-use, tenant-bound", () => {
  const { state, stateHash, expiresAt } = newState(1_000);
  assert.notEqual(stateHash, state);
  assert.equal(stateHash, hashToken(state));
  const row = { userId: "u1", workspaceId: "w1", expiresAt, usedAt: null };
  assert.deepEqual(validateState(row, { userId: "u1", workspaceId: "w1" }, 2_000), { ok: true });
  assert.equal(validateState(row, { userId: "u2", workspaceId: "w1" }, 2_000).ok, false);
  assert.equal(validateState(row, { userId: "u1", workspaceId: "w2" }, 2_000).ok, false);
  assert.equal(validateState({ ...row, usedAt: new Date() }, { userId: "u1", workspaceId: "w1" }, 2_000).ok, false);
  assert.equal(validateState(row, { userId: "u1", workspaceId: "w1" }, expiresAt.getTime() + 1).ok, false);
  assert.equal(validateState(null, { userId: "u1", workspaceId: "w1" }).ok, false);
});

test("pending pages encrypted, public view redacts tokens", () => {
  const pages = [{ id: "111", name: "Shop", accessToken: "PAGE_TOKEN_SHOULD_NOT_LEAK" }];
  const stored = encryptPendingPages(pages, env)!;
  assert.ok(!stored.includes("PAGE_TOKEN_SHOULD_NOT_LEAK"));
  assert.deepEqual(decryptPendingPages(stored, env), pages);
  assert.deepEqual(publicPendingPages(pages), [{ id: "111", name: "Shop" }]);
  assert.equal(decryptPendingPages(stored, { CHANNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") }), null);
});

test("duplicate Page claim: conflict across workspaces", () => {
  assert.equal(pageClaimDecision(null, "w1"), "create");
  assert.equal(pageClaimDecision({ workspaceId: "w1", status: "connected" }, "w1"), "update_own");
  assert.equal(pageClaimDecision({ workspaceId: "w2", status: "connected" }, "w1"), "conflict");
  assert.equal(pageClaimDecision({ workspaceId: "w2", status: "disconnected" }, "w1"), "create");
});

test("webhook routing: DB first, env legacy, unknown/disconnected rejected", () => {
  const tokenEncrypted = encryptSecret("db-page-token", env);
  assert.deepEqual(
    routePage("111", { workspaceId: "w1", status: "connected", tokenEncrypted }, "999", "env-token", env),
    { kind: "db", workspaceId: "w1", pageToken: "db-page-token" });
  assert.deepEqual(routePage("999", null, "999", "env-token", env),
    { kind: "env_legacy", pageToken: "env-token" });
  assert.equal(routePage("555", null, "999", "env-token", env).kind, "reject");
  assert.equal(routePage("111", { workspaceId: "w1", status: "disconnected", tokenEncrypted }, "999", "env-token", env).kind, "reject");
  assert.equal(routePage(undefined, null, "999", "env-token", env).kind, "reject");
  // Connected row, unreadable token, not the env Page: never use env token.
  assert.equal(routePage("111", { workspaceId: "w1", status: "connected", tokenEncrypted: "v1.bad.bad.bad" }, "999", "env-token", env).kind, "reject");
});

const fakeFetch = (handler: (url: string) => { ok: boolean; status: number; body: unknown }) =>
  async (url: string) => { const r = handler(url); return { ok: r.ok, status: r.status, json: async () => r.body }; };

test("code exchange server-side, long-lived upgrade, error honest", async () => {
  const ok = await exchangeCode(cfg, "code1", fakeFetch((url) =>
    url.includes("fb_exchange_token")
      ? { ok: true, status: 200, body: { access_token: "long-token" } }
      : { ok: true, status: 200, body: { access_token: "short-token" } }));
  assert.deepEqual(ok, { ok: true, data: { userToken: "long-token" } });
  const bad = await exchangeCode(cfg, "bad", fakeFetch(() =>
    ({ ok: false, status: 400, body: { error: { code: 100, message: "bad code" } } })));
  assert.equal(bad.ok, false);
});

test("page list: MANAGE/MESSAGING/omitted tasks + verified token; subscribe requires success", async () => {
  // Realistic Graph shapes: Login for Business may return MESSAGING task
  // or omit tasks entirely (live CYBER COVE connect, 2026-12-29).
  const debugOk = (id: string) => ({ data: { app_id: "123", type: "PAGE", profile_id: id,
    is_valid: true, scopes: ["pages_show_list", "pages_messaging", "pages_manage_metadata"] } });
  const listed = await listManageablePages(cfg, "user-token", fakeFetch((url) => {
    if (url.includes("debug_token")) {
      const input = new URL(url).searchParams.get("input_token");
      return { ok: true, status: 200, body: debugOk(input === "t1" ? "1" : input === "t4" ? "4" : "5") };
    }
    return { ok: true, status: 200, body: { data: [
      { id: "1", name: "Mine", access_token: "t1", tasks: ["MANAGE", "CREATE_CONTENT"] },
      { id: "2", name: "Viewer only", access_token: "t2", tasks: ["ANALYZE"] },
      { id: "3", name: "No token", tasks: ["MANAGE"] },
      { id: 4, name: "Messaging task", access_token: "t4", tasks: ["MESSAGING", "MODERATE"] },
      { id: "5", name: "No tasks field", access_token: "t5" },
    ] } };
  }));
  assert.deepEqual(listed.ok && listed.data.pages, [
    { id: "1", name: "Mine", accessToken: "t1" },
    { id: "4", name: "Messaging task", accessToken: "t4" },
    { id: "5", name: "No tasks field", accessToken: "t5" },
  ]);

  // Fail closed: invalid token, wrong app, wrong Page, no messaging scope.
  for (const debug of [
    { data: { app_id: "123", type: "PAGE", profile_id: "1", is_valid: false, scopes: ["pages_messaging"] } },
    { data: { app_id: "999", type: "PAGE", profile_id: "1", is_valid: true, scopes: ["pages_messaging"] } },
    { data: { app_id: "123", type: "PAGE", profile_id: "777", is_valid: true, scopes: ["pages_messaging"] } },
    { data: { app_id: "123", type: "USER", profile_id: "1", is_valid: true, scopes: ["pages_messaging"] } },
    { data: { app_id: "123", type: "PAGE", profile_id: "1", is_valid: true, scopes: ["pages_show_list"] } },
  ]) {
    const r = await listManageablePages(cfg, "user-token", fakeFetch((url) =>
      url.includes("debug_token")
        ? { ok: true, status: 200, body: debug }
        : { ok: true, status: 200, body: { data: [{ id: "1", name: "Mine", access_token: "t1" }] } }));
    assert.deepEqual(r.ok && r.data.pages, []);
  }
  // Granular scope targeted at the Page counts as messaging capability.
  const granular = await listManageablePages(cfg, "user-token", fakeFetch((url) =>
    url.includes("debug_token")
      ? { ok: true, status: 200, body: { data: { app_id: "123", type: "PAGE", profile_id: "1",
          is_valid: true, granular_scopes: [{ scope: "pages_messaging", target_ids: ["1"] }] } } }
      : { ok: true, status: 200, body: { data: [{ id: "1", name: "Mine", access_token: "t1", tasks: [{ name: "MESSAGING" }] }] } }));
  assert.deepEqual(granular.ok && granular.data.pages, [{ id: "1", name: "Mine", accessToken: "t1" }]);

  let body = "";
  const sub = await subscribePage(cfg, { id: "1", name: "Mine", accessToken: "t1" },
    async (_url: string, init?: { body?: string }) => { body = init?.body ?? "";
      return { ok: true, status: 200, json: async () => ({ success: true }) }; });
  assert.equal(sub.ok, true);
  assert.ok(decodeURIComponent(body).includes("subscribed_fields=messages,messaging_postbacks"));
  assert.ok(!decodeURIComponent(body).includes("feed"));
  const fail = await subscribePage(cfg, { id: "1", name: "Mine", accessToken: "t1" },
    fakeFetch(() => ({ ok: true, status: 200, body: { success: false } })));
  assert.equal(fail.ok, false);
});
