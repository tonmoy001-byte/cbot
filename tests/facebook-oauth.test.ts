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

test("dialog requests minimum scopes incl business_management, no instagram", () => {
  const u = new URL(dialogUrl(cfg, "state123"));
  assert.equal(u.searchParams.get("state"), "state123");
  assert.equal(u.searchParams.get("redirect_uri"), cfg.redirectUri);
  const scope = u.searchParams.get("scope")!;
  // Exact list: engagement scopes were rejected live as Invalid Scopes.
  assert.deepEqual(scope.split(","),
    ["pages_show_list", "pages_messaging", "pages_manage_metadata", "business_management"]);
  assert.deepEqual([...OAUTH_SCOPES], scope.split(","));
  assert.ok(!/instagram|publish|ads|email|engagement/.test(scope));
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
  assert.deepEqual(ok, { ok: true, data: { userToken: "long-token", shortToken: "short-token" } });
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

test("debug_token soft failures fall back to Page probe; diagnostics safe", async () => {
  const accounts = { data: [{ id: "1", name: "Mine", access_token: "t1", tasks: ["MESSAGING"] }] };
  // Granular messaging with empty target_ids (Login for Business shape).
  const granularEmpty = await listManageablePages(cfg, "user-token", fakeFetch((url) =>
    url.includes("debug_token")
      ? { ok: true, status: 200, body: { data: { app_id: "123", type: "PAGE", profile_id: "1",
          is_valid: true, scopes: ["pages_show_list"],
          granular_scopes: [{ scope: "pages_messaging", target_ids: [] }] } } }
      : { ok: true, status: 200, body: accounts }));
  assert.equal(granularEmpty.ok && granularEmpty.data.pages.length, 1);
  // debug_token call errors / scope absent at token level, probe proves token.
  for (const debug of [
    { ok: false, status: 400, body: { error: { code: 100 } } },
    { ok: true, status: 200, body: { data: { app_id: "123", type: "PAGE", profile_id: "1",
        is_valid: true, scopes: ["pages_show_list", "pages_manage_metadata"] } } },
  ]) {
    const r = await listManageablePages(cfg, "user-token", fakeFetch((url) =>
      url.includes("debug_token") ? debug
      : url.includes("me/accounts") ? { ok: true, status: 200, body: accounts }
      : { ok: true, status: 200, body: { id: "1", name: "Mine" } }));
    assert.equal(r.ok && r.data.pages.length, 1);
    assert.ok(r.ok && Object.keys(r.data.diagnostics.rejected).some((k) => k.endsWith("_probe_ok")));
    assert.ok(r.ok && !JSON.stringify(r.data.diagnostics).includes("t1"));
  }
  // Probe fails too: rejected with reason code, no token in diagnostics.
  const dead = await listManageablePages(cfg, "user-token", fakeFetch((url) =>
    url.includes("me/accounts") ? { ok: true, status: 200, body: accounts }
    : { ok: false, status: 400, body: { error: { code: 190 } } }));
  assert.deepEqual(dead.ok && dead.data.pages, []);
  assert.ok(dead.ok && dead.data.diagnostics.rejected["debug_graph_400_code_190"] === 1);
  // Empty accounts with long token retries short token.
  const retry = await listManageablePages(cfg, "long-token", fakeFetch((url) => {
    if (url.includes("debug_token"))
      return { ok: true, status: 200, body: { data: { app_id: "123", type: "PAGE",
        profile_id: "1", is_valid: true, scopes: ["pages_messaging"] } } };
    return new URL(url).searchParams.get("access_token") === "short-token"
      ? { ok: true, status: 200, body: accounts }
      : { ok: true, status: 200, body: { data: [] } };
  }), "short-token");
  assert.equal(retry.ok && retry.data.pages.length, 1);
});

test("config_id dialog param only when META_LOGIN_CONFIG_ID set + numeric", () => {
  const withCfg = oauthConfig({ ...env, META_LOGIN_CONFIG_ID: "987654321" })!;
  const cfgUrl = new URL(dialogUrl(withCfg, "s"));
  assert.equal(cfgUrl.searchParams.get("config_id"), "987654321");
  // config_id replaces scope: configuration defines permissions.
  assert.equal(cfgUrl.searchParams.get("scope"), null);
  assert.equal(new URL(dialogUrl(cfg, "s")).searchParams.get("config_id"), null);
  const bad = oauthConfig({ ...env, META_LOGIN_CONFIG_ID: "not-a-config" })!;
  assert.equal(new URL(dialogUrl(bad, "s")).searchParams.get("config_id"), null);
});

test("accounts empty: granular target_ids -> Page token fallback", async () => {
  // Live shape 2026-12-29: consent passes, /me/accounts [] both retries,
  // granted Page id only in debug_token granular_scopes target_ids.
  const r = await listManageablePages(cfg, "long-token", fakeFetch((url) => {
    const u = new URL(url);
    if (url.includes("debug_token")) {
      return u.searchParams.get("input_token") === "long-token"
        ? { ok: true, status: 200, body: { data: { app_id: "123", type: "USER", is_valid: true,
            scopes: ["pages_show_list", "pages_messaging", "pages_manage_metadata"],
            granular_scopes: [
              { scope: "pages_messaging", target_ids: ["890881904100055"] },
              { scope: "pages_show_list", target_ids: ["890881904100055", "999"] },
            ] } } }
        : { ok: true, status: 200, body: { data: { app_id: "123", type: "PAGE",
            profile_id: "890881904100055", is_valid: true, scopes: ["pages_messaging"] } } };
    }
    if (url.includes("me/accounts")) return { ok: true, status: 200, body: { data: [] } };
    if (url.includes("890881904100055"))
      return { ok: true, status: 200, body: { id: "890881904100055", name: "CYBER COVE", access_token: "page-token" } };
    return { ok: false, status: 400, body: { error: { code: 100 } } };
  }), "short-token");
  assert.deepEqual(r.ok && r.data.pages,
    [{ id: "890881904100055", name: "CYBER COVE", accessToken: "page-token" }]);
  assert.ok(r.ok && r.data.diagnostics.rejected["granular_pages_found"] === 1);
  assert.ok(r.ok && !JSON.stringify(r.data.diagnostics).includes("page-token"));
  assert.ok(r.ok && !JSON.stringify(r.data.diagnostics).includes("890881904100055"));
});

test("accounts empty: granular rejected/wrong app, business pages fallback", async () => {
  const r = await listManageablePages(cfg, "user-token", fakeFetch((url) => {
    if (url.includes("debug_token")) {
      return new URL(url).searchParams.get("input_token") === "user-token"
        ? { ok: true, status: 200, body: { data: { app_id: "999", is_valid: true,
            granular_scopes: [{ scope: "pages_messaging", target_ids: ["1"] }] } } }
        : { ok: true, status: 200, body: { data: { app_id: "123", type: "PAGE",
            profile_id: "2", is_valid: true, scopes: ["pages_messaging"] } } };
    }
    if (url.includes("me/accounts")) return { ok: true, status: 200, body: { data: [] } };
    if (url.includes("me/businesses"))
      return { ok: true, status: 200, body: { data: [{ id: "555",
        owned_pages: { data: [{ id: "2", name: "Portfolio Page", access_token: "t2" }] },
        client_pages: { data: [] } }] } };
    return { ok: false, status: 400, body: { error: { code: 100 } } };
  }));
  assert.deepEqual(r.ok && r.data.pages, [{ id: "2", name: "Portfolio Page", accessToken: "t2" }]);
  assert.ok(r.ok && r.data.diagnostics.rejected["granular_debug_rejected"] === 1);
  assert.ok(r.ok && r.data.diagnostics.rejected["business_pages_found"] === 1);
  // Everything empty/refused: honest empty, reason codes only.
  const none = await listManageablePages(cfg, "user-token", fakeFetch((url) =>
    url.includes("debug_token")
      ? { ok: true, status: 200, body: { data: { app_id: "123", is_valid: true, granular_scopes: [] } } }
      : url.includes("me/businesses")
        ? { ok: false, status: 403, body: { error: { code: 200 } } }
        : { ok: true, status: 200, body: { data: [] } }));
  assert.deepEqual(none.ok && none.data.pages, []);
  assert.ok(none.ok && none.data.diagnostics.rejected["granular_no_targets"] >= 1);
});

test("business lookup fails -> granular business ids -> owned_pages; granular node graph code", async () => {
  const r = await listManageablePages(cfg, "user-token", fakeFetch((url) => {
    if (url.includes("debug_token"))
      return new URL(url).searchParams.get("input_token") === "t7"
        ? { ok: true, status: 200, body: { data: { app_id: "123", type: "PAGE",
            profile_id: "7", is_valid: true, scopes: ["pages_messaging"] } } }
        : { ok: true, status: 200, body: { data: { app_id: "123", type: "USER", is_valid: true,
            granular_scopes: [
              { scope: "pages_messaging", target_ids: ["7"] },
              { scope: "business_management", target_ids: ["555"] }] } } };
    if (url.includes("me/accounts")) return { ok: true, status: 200, body: { data: [] } };
    if (url.includes("me/businesses"))
      return { ok: false, status: 400, body: { error: { code: 100 } } };
    if (url.includes("555/owned_pages"))
      return { ok: true, status: 200, body: { data: [{ id: "7", name: "Sanitary", access_token: "t7" }] } };
    if (url.includes("555/client_pages"))
      return { ok: true, status: 200, body: { data: [] } };
    if (url.includes("/7?") || url.includes("v") && url.includes("7"))
      return { ok: false, status: 400, body: { error: { code: 100 } } };
    return { ok: false, status: 400, body: { error: { code: 100 } } };
  }));
  assert.deepEqual(r.ok && r.data.pages, [{ id: "7", name: "Sanitary", accessToken: "t7" }]);
  assert.ok(r.ok && r.data.diagnostics.rejected["business_lookup_graph_400_code_100"] === 1);
  assert.ok(r.ok && Object.keys(r.data.diagnostics.rejected)
    .some((k) => k.startsWith("granular_page_token_missing_graph_")));
});
