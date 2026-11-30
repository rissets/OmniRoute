import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "omniroute-o2-"));
process.env.DATA_DIR = TEST_DATA_DIR;
process.env.DISABLE_SQLITE_AUTO_BACKUP = "true";
process.env.INITIAL_PASSWORD = "o2-operator-password";
process.env.OMNIROUTE_MANAGEMENT_TOKEN = "mgmt-o2-secret-token";

test.after(() => {
  fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  delete process.env.INITIAL_PASSWORD;
  delete process.env.OMNIROUTE_MANAGEMENT_TOKEN;
  delete process.env.OMNIROUTE_REQUIRE_ENCRYPTION;
  delete process.env.OMNIROUTE_ALLOW_LOCAL_PROVIDER_URLS;
});

test("fail-closed encryption rejects writes when STORAGE_ENCRYPTION_KEY is missing in strict mode", async () => {
  const prevKey = process.env.STORAGE_ENCRYPTION_KEY;
  const prevStrict = process.env.OMNIROUTE_REQUIRE_ENCRYPTION;
  delete process.env.STORAGE_ENCRYPTION_KEY;
  process.env.OMNIROUTE_REQUIRE_ENCRYPTION = "true";

  const enc = await import("../../src/lib/db/encryption.ts");
  enc._resetEncryptionKeyCacheForTest?.();

  assert.throws(() => enc.assertStorageEncryptionConfigured(), /STORAGE_ENCRYPTION_KEY/);
  assert.throws(() => enc.encrypt("sk-secret-key-123"), /STORAGE_ENCRYPTION_KEY/);

  process.env.STORAGE_ENCRYPTION_KEY = "test-o2-storage-encryption-key-32-bytes!";
  enc._resetEncryptionKeyCacheForTest?.();
  const cipher = enc.encrypt("sk-secret-key-123");
  assert.ok(typeof cipher === "string" && cipher.startsWith("enc:v1:"));
  assert.equal(enc.decrypt(cipher), "sk-secret-key-123");

  if (prevKey === undefined) delete process.env.STORAGE_ENCRYPTION_KEY;
  else process.env.STORAGE_ENCRYPTION_KEY = prevKey;
  if (prevStrict === undefined) delete process.env.OMNIROUTE_REQUIRE_ENCRYPTION;
  else process.env.OMNIROUTE_REQUIRE_ENCRYPTION = prevStrict;
  enc._resetEncryptionKeyCacheForTest?.();
});

test("provider node URL guard rejects HTTP/private/loopback/metadata by default and allows local override when enabled", async () => {
  const prevLocal = process.env.OMNIROUTE_ALLOW_LOCAL_PROVIDER_URLS;
  delete process.env.OMNIROUTE_ALLOW_LOCAL_PROVIDER_URLS;

  const { validateProviderNodeBaseUrl } =
    await import("../../src/app/api/provider-nodes/urlGuard.ts");

  // Public HTTPS passes
  assert.equal(validateProviderNodeBaseUrl("https://api-ai.hellodigi.id/v1"), null);

  // HTTP, loopback, private LAN, and metadata fail by default
  for (const badUrl of [
    "http://api-ai.hellodigi.id/v1",
    "http://127.0.0.1:20129/v1",
    "https://localhost:20129/v1",
    "https://10.0.0.5/v1",
    "http://169.254.169.254/latest/meta-data/",
  ]) {
    const res = validateProviderNodeBaseUrl(badUrl);
    assert.ok(res, `Expected rejection for ${badUrl} when local override is off`);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.ok(
      typeof body?.error?.details?.[0]?.message === "string" &&
        body.error.details[0].message.length > 10
    );
  }

  // With controlled local override enabled, loopback/LAN digiroute passes while metadata stays blocked
  process.env.OMNIROUTE_ALLOW_LOCAL_PROVIDER_URLS = "true";
  assert.equal(validateProviderNodeBaseUrl("http://127.0.0.1:20129/v1"), null);
  assert.equal(validateProviderNodeBaseUrl("http://digiroute:20129/v1"), null);
  const metadataBlocked = validateProviderNodeBaseUrl("http://169.254.169.254/latest/meta-data/");
  assert.equal(metadataBlocked?.status, 400);

  if (prevLocal === undefined) delete process.env.OMNIROUTE_ALLOW_LOCAL_PROVIDER_URLS;
  else process.env.OMNIROUTE_ALLOW_LOCAL_PROVIDER_URLS = prevLocal;
});

test("curated providers list exposes only the DigiPod preset, Claude, OpenAI, Gemini, and Custom Compatible", async () => {
  const curated =
    await import("../../src/app/(dashboard)/dashboard/providers/bpCuratedProviders.ts");

  assert.deepEqual([...curated.CURATED_APIKEY_PROVIDER_IDS].sort(), [
    "anthropic",
    "gemini",
    "openai",
  ]);
  assert.equal(curated.PROVIDER_SYNC_DEFAULT_NODE.id, "openai-compatible-chat-digipod");
  assert.equal(curated.PROVIDER_SYNC_DEFAULT_NODE.name, "DigiPod");
  assert.equal(curated.PROVIDER_SYNC_DEFAULT_NODE.baseUrl, "https://api-ai.digipod.id/v1");
  assert.equal(curated.PROVIDER_SYNC_DEFAULT_NODE.prefix, "digipod");
  assert.equal(curated.HELLODIGI_DEFAULT_NODE, curated.PROVIDER_SYNC_DEFAULT_NODE);
  assert.equal(curated.isCuratedDashboardProvider("openai"), true);
  assert.equal(curated.isCuratedDashboardProvider("anthropic"), true);
  assert.equal(curated.isCuratedDashboardProvider("gemini"), true);
  assert.equal(curated.isCuratedDashboardProvider("provider-sync"), true);
  assert.equal(curated.isCuratedDashboardProvider("hellodigi"), true);
  assert.equal(curated.isCuratedDashboardProvider("digipod"), true);
  assert.equal(curated.isCuratedDashboardProvider("openai-compatible-chat-abc"), true);
  assert.equal(curated.isCuratedDashboardProvider("anthropic-compatible-xyz"), true);
  assert.equal(curated.isCuratedDashboardProvider("codex"), false);
  assert.equal(curated.isCuratedDashboardProvider("cursor"), false);
  assert.equal(curated.isCuratedDashboardProvider("kimi-coding"), false);
});

test("providers page curation excludes non-curated static categories, sections, and summary tabs", async () => {
  const curated =
    await import("../../src/app/(dashboard)/dashboard/providers/bpCuratedProviders.ts");
  const { getStaticProviderCatalogGroup } = await import("../../src/lib/providers/catalog.ts");
  const { buildStaticProviderEntries } =
    await import("../../src/app/(dashboard)/dashboard/providers/providerPageUtils.ts");

  const emptyStats = () => ({ total: 0 });
  const nonCuratedCategories = [
    "oauth",
    "no-auth",
    "web-cookie",
    "local",
    "search",
    "audio",
    "cloud-agent",
    "upstream-proxy",
  ] as const;

  for (const category of nonCuratedCategories) {
    const rawEntries = buildStaticProviderEntries(category, emptyStats);
    assert.ok(rawEntries.length > 0, `expected upstream ${category} catalog to be non-empty`);
    assert.deepEqual(
      curated.filterCuratedProviderEntries(rawEntries),
      [],
      `expected ${category} curated entries to be empty`
    );
  }

  // API key catalog contains ~150+ providers upstream, but only anthropic/gemini/openai survive curation
  const rawApiKeyGroup = getStaticProviderCatalogGroup("apikey");
  assert.ok(Object.keys(rawApiKeyGroup.providers).length > 10);
  const curatedApiKeyEntries = curated.filterCuratedProviderEntries(
    buildStaticProviderEntries("apikey", emptyStats)
  );
  assert.deepEqual(curatedApiKeyEntries.map((entry) => entry.providerId).sort(), [
    "anthropic",
    "gemini",
    "openai",
  ]);

  // Compatible nodes remain allowed alongside the 3 curated API key providers
  const compatibleSample = [
    { providerId: "openai-compatible-chat-provider-sync" },
    { providerId: "anthropic-compatible-custom-1" },
    { providerId: "openrouter" },
  ];
  assert.deepEqual(
    curated.filterCuratedProviderEntries(compatibleSample).map((e) => e.providerId),
    ["openai-compatible-chat-provider-sync", "anthropic-compatible-custom-1"]
  );

  // Summary card visibility keeps All, API Key, Compatible, and hides zero-count non-curated tabs
  assert.equal(curated.isCuratedSummaryCategoryVisible(null, 3), true);
  assert.equal(curated.isCuratedSummaryCategoryVisible("apikey", 3), true);
  assert.equal(curated.isCuratedSummaryCategoryVisible("compatible", 0), true);
  for (const hiddenKey of [
    "oauth",
    "ide",
    "free",
    "no-auth",
    "upstream-proxy",
    "webcookie",
    "search",
    "webfetch",
    "audio",
    "local",
    "cloudagent",
  ]) {
    assert.equal(
      curated.isCuratedSummaryCategoryVisible(hiddenKey, 0),
      false,
      `expected summary tab ${hiddenKey} to be hidden when total is 0`
    );
  }

  // Verify providers/page.tsx and ProviderSummaryCard.tsx wire these curation guards
  const pageSrc = fs.readFileSync(
    path.resolve("src/app/(dashboard)/dashboard/providers/page.tsx"),
    "utf8"
  );
  assert.match(pageSrc, /filterCuratedProviderEntries\(\s*buildStaticProviderEntries\("apikey"/);
  assert.match(pageSrc, /filterCuratedProviderEntries\(\s*buildStaticProviderEntries\("oauth"/);
  assert.match(pageSrc, /filterCuratedProviderEntries\(\s*buildStaticProviderEntries\("no-auth"/);
  assert.match(pageSrc, /freeSectionEntriesAll:\s*DashboardProviderEntry\[\]\s*=\s*\[\]/);
  assert.match(pageSrc, /webFetchEntriesAll:\s*DashboardProviderEntry\[\]\s*=\s*\[\]/);
  assert.match(pageSrc, /availableServiceKinds=\{availableServiceKinds\}/);

  const summarySrc = fs.readFileSync(
    path.resolve("src/app/(dashboard)/dashboard/providers/components/ProviderSummaryCard.tsx"),
    "utf8"
  );
  assert.match(
    summarySrc,
    /isCuratedSummaryCategoryVisible\(category\.key,\s*category\.stat\.total\)/
  );
  assert.match(summarySrc, /visibleServiceKindChips\.length\s*>\s*0/);
});

test("combo pool homogeneity validator enforces Provider Sync-only vs Direct-USD-only and rejects auto/*", async () => {
  const { resolveHellodigiPrefixesFromDb, validateComboPoolHomogeneity } =
    await import("../../src/lib/combos/poolHomogeneity.ts");

  const prefixes = resolveHellodigiPrefixesFromDb();
  assert.equal(prefixes.includes("provider-sync"), true);
  assert.equal(prefixes.includes("tenant-sync"), true);
  assert.equal(prefixes.includes("hellodigi"), true);
  assert.equal(prefixes.includes("digipod"), true);
  assert.equal(prefixes.includes("digiroute"), true);

  const syncOk = validateComboPoolHomogeneity([
    "provider-sync/deepseek-v4.1-flash",
    "hellodigi/qwen3-coder",
    "digipod/claude-fable-5.2",
  ]);
  assert.equal(syncOk.valid, true);
  assert.equal(syncOk.poolClass, "hellodigi");

  const usdOk = validateComboPoolHomogeneity([
    "openai/gpt-4o-mini",
    "anthropic/claude-sonnet-4-5",
    "gemini/gemini-2.5-flash",
  ]);
  assert.equal(usdOk.valid, true);
  assert.equal(usdOk.poolClass, "direct_usd");

  const mixed = validateComboPoolHomogeneity([
    "provider-sync/deepseek-v4.1-flash",
    "openai/gpt-4o-mini",
  ]);
  assert.equal(mixed.valid, false);
  assert.equal(mixed.code, "COMBO_MIXED_POOL_FORBIDDEN");
  assert.match(mixed.error || "", /Provider Sync/);

  const autoRejected = validateComboPoolHomogeneity(["auto/best"]);
  assert.equal(autoRejected.valid, false);
  assert.equal(autoRejected.code, "COMBO_AUTO_TARGET_FORBIDDEN");
});

test("operator-pool route proxies Gateway BP tenant-sync & provider-pools via OIDC without leaking secrets", async () => {
  const calls: Array<{ url: string; method: string; auth: string | null }> = [];
  const origFetch = globalThis.fetch;

  process.env.GATEWAY_BP_INTERNAL_URL = "http://gateway-bp.test:8090";
  process.env.GATEWAY_BP_OIDC_TOKEN_URL =
    "http://identity.test/realms/bpbatam/protocol/openid-connect/token";
  process.env.GATEWAY_BP_OIDC_CLIENT_ID = "bpbatam-omniroute-ui";
  process.env.GATEWAY_BP_OIDC_CLIENT_SECRET = "super-secret-oidc-client-secret";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method || "GET", auth: headers.get("authorization") });

    if (url.endsWith("/protocol/openid-connect/token")) {
      return Response.json({ access_token: "oidc-token-xyz-secret", expires_in: 300 });
    }
    if (url.includes("/api/bpbatam/tenant-sync?view=operator-pool")) {
      return Response.json({
        enabled: true,
        profile_id: "hellodigi",
        quota: { remaining_tokens: 900000, granted_tokens: 1000000 },
      });
    }
    if (url.endsWith("/api/bpbatam/tenant-sync/config")) {
      return Response.json({ enabled: true, pull_interval_seconds: 300 });
    }
    if (url.endsWith("/api/bpbatam/billing/provider-pools")) {
      return Response.json({
        direct_pool: { balance_nano_usd: 25000000000 },
        providers: [
          { provider_profile_id: "openai", display_name: "OpenAI", spent_nano_usd: 1000 },
        ],
      });
    }
    if (url.includes("/providers/__readiness_probe__/models")) {
      return new Response("Ready", { status: 404 });
    }
    if (url.includes("/models?refresh=true&excludeCustom=true")) {
      assert.ok(headers.has("x-model-sync-internal-auth"));
      return Response.json({ source: "api", models: [{ id: "test-model", name: "Test Model" }] });
    }
    if (url.endsWith("/api/bpbatam/billing/model-prices")) {
      return Response.json({ models: [] });
    }
    if (url.endsWith("/api/bpbatam/tenant-sync/pull")) {
      return Response.json({ status: "synced", remaining_tokens: 950000 });
    }
    if (url.endsWith("/api/bpbatam/catalog/invalidate")) {
      return Response.json({ invalidated: true });
    }
    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;

  try {
    const { GET, POST } = await import("../../src/app/api/operator-pool/route.ts");
    const { notifyGatewayBpCatalogChanged } =
      await import("../../src/lib/gatewayBp/catalogNotify.ts");

    const mgmtHeaders = { Authorization: `Bearer ${process.env.OMNIROUTE_MANAGEMENT_TOKEN}` };
    const getRes = await GET(
      new Request("http://127.0.0.1:20128/api/operator-pool", { headers: mgmtHeaders })
    );
    assert.equal(getRes.status, 200);
    const getData = await getRes.json();
    const serialized = JSON.stringify(getData);

    assert.equal(getData.configured, true);
    assert.equal(getData.hellodigi.quota.remaining_tokens, 900000);
    assert.equal(getData.providerPools.direct_pool.balance_nano_usd, 25000000000);
    assert.equal(serialized.includes("oidc-token-xyz-secret"), false);
    assert.equal(serialized.includes("super-secret-oidc-client-secret"), false);

    const { createProviderNode, deleteProviderNode } =
      await import("../../src/lib/db/providers/nodes.ts");
    const { createProviderConnection, deleteProviderConnection } =
      await import("../../src/lib/db/providers.ts");
    const { getSyncedAvailableModelsForConnection } = await import("../../src/lib/db/models.ts");
    const nodeId = "openai-compatible-chat-digipod-sync-test";
    await createProviderNode({
      id: nodeId,
      type: "openai-compatible",
      apiType: "chat",
      prefix: "digipod",
      name: "DigiPod",
      baseUrl: "https://api-ai.digipod.id/v1",
    });
    const connection = await createProviderConnection({
      provider: nodeId,
      name: "DigiPod",
      authType: "apikey",
      apiKey: "test-digipod-key",
      isActive: true,
    });
    assert.ok(connection);
    const pullRes = await POST(
      new Request("http://127.0.0.1:20128/api/operator-pool", {
        method: "POST",
        headers: { ...mgmtHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pull" }),
      })
    );
    assert.equal(pullRes.status, 200);
    assert.equal((await pullRes.json()).synced_models, 1);
    const synced = await getSyncedAvailableModelsForConnection(nodeId, String(connection.id));
    assert.deepEqual(
      synced.map((model) => model.id),
      ["test-model"]
    );
    await deleteProviderConnection(String(connection.id));
    await deleteProviderNode(nodeId);

    const invalidTopup = await POST(
      new Request("http://127.0.0.1:20128/api/operator-pool", {
        method: "POST",
        headers: { ...mgmtHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "topup", amount_usd: 100 }),
      })
    );
    assert.equal(invalidTopup.status, 400);
    const invalidTopupJson = await invalidTopup.json();
    assert.match(String(invalidTopupJson.error || ""), /DigiPod/);

    await notifyGatewayBpCatalogChanged();
    assert.ok(
      calls.some(
        (c) =>
          c.url.endsWith("/api/bpbatam/catalog/invalidate") &&
          c.auth === "Bearer oidc-token-xyz-secret"
      )
    );
  } finally {
    globalThis.fetch = origFetch;
    delete process.env.GATEWAY_BP_INTERNAL_URL;
    delete process.env.GATEWAY_BP_OIDC_TOKEN_URL;
    delete process.env.GATEWAY_BP_OIDC_CLIENT_ID;
    delete process.env.GATEWAY_BP_OIDC_CLIENT_SECRET;
  }
});

test("/api/pricing/models includes the DigiPod preset and newly added compatible nodes (0 models) with metadata and PricingTab curation", async () => {
  const coreDb = await import("../../src/lib/db/core.ts");
  const nodes = await import("../../src/lib/db/providers/nodes.ts");
  const models = await import("../../src/lib/db/models.ts");
  const pricingModelsRoute = await import("../../src/app/api/pricing/models/route.ts");
  const pricingRoute = await import("../../src/app/api/pricing/route.ts");
  const curated =
    await import("../../src/app/(dashboard)/dashboard/providers/bpCuratedProviders.ts");

  coreDb.resetDbInstance();
  coreDb.getDbInstance();

  const origFetch = globalThis.fetch;
  const invalidateCalls: string[] = [];
  process.env.GATEWAY_BP_INTERNAL_URL = "http://gateway-bp.test:8090";
  process.env.GATEWAY_BP_OIDC_TOKEN_URL =
    "http://identity.test/realms/bpbatam/protocol/openid-connect/token";
  process.env.GATEWAY_BP_OIDC_CLIENT_ID = "bpbatam-omniroute-ui";
  process.env.GATEWAY_BP_OIDC_CLIENT_SECRET = "super-secret-oidc-client-secret";

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith("/protocol/openid-connect/token")) {
      return Response.json({ access_token: "oidc-pricing-token", expires_in: 300 });
    }
    if (url.endsWith("/api/bpbatam/catalog/invalidate")) {
      invalidateCalls.push(url);
      return Response.json({ invalidated: true });
    }
    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;

  try {
    const providerSyncId = curated.PROVIDER_SYNC_DEFAULT_NODE.id;
    const newOpenaiCompatId = "openai-compatible-chat-new-provider-1111";
    const newAnthropicCompatId = "anthropic-compatible-custom-2222";

    await nodes.createProviderNode({
      id: providerSyncId,
      type: curated.PROVIDER_SYNC_DEFAULT_NODE.type,
      prefix: curated.PROVIDER_SYNC_DEFAULT_NODE.prefix,
      name: curated.PROVIDER_SYNC_DEFAULT_NODE.name,
      apiType: curated.PROVIDER_SYNC_DEFAULT_NODE.apiType,
      baseUrl: curated.PROVIDER_SYNC_DEFAULT_NODE.baseUrl,
    });
    await nodes.createProviderNode({
      id: newOpenaiCompatId,
      type: "openai-compatible",
      prefix: "acme-openai",
      name: "Acme OpenAI Proxy",
      apiType: "chat",
      baseUrl: "https://acme.example.com/v1",
    });
    await nodes.createProviderNode({
      id: newAnthropicCompatId,
      type: "anthropic-compatible",
      prefix: "acme-claude",
      name: "Acme Claude Proxy",
      baseUrl: "https://claude-proxy.example.com/v1",
    });
    await models.replaceSyncedAvailableModelsForConnection(
      newAnthropicCompatId,
      newAnthropicCompatId,
      [{ id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" }]
    );

    const res = await pricingModelsRoute.GET();
    assert.equal(res.status, 200);
    const catalog = (await res.json()) as Record<
      string,
      {
        id: string;
        alias: string;
        name?: string;
        authType: string;
        format: string;
        displayPrefix?: string;
        pricingKey?: string;
        modelCount: number;
        models: Array<{ id: string; name: string }>;
      }
    >;

    // DigiPod preset with 0 models is still present with real name, apikey, openai format, displayPrefix, pricingKey
    const providerSync = catalog[providerSyncId];
    assert.ok(providerSync, "DigiPod preset must appear in /api/pricing/models even with 0 models");
    assert.equal(providerSync.id, providerSyncId);
    assert.equal(providerSync.alias, providerSyncId);
    assert.equal(providerSync.name, "DigiPod");
    assert.equal(providerSync.authType, "apikey");
    assert.equal(providerSync.format, "openai");
    assert.equal(providerSync.displayPrefix, "digipod");
    assert.equal(providerSync.pricingKey, "digipod");
    assert.equal(providerSync.modelCount, 0);

    const { saveSyncedPricing, getSyncedPricing } = await import("../../src/lib/pricingSync.ts");
    const rate = { input: 0.5, output: 1 };
    saveSyncedPricing({ hellodigi: { "test-model": rate, "hellodigi/test-model": rate } });
    const pricedCatalog = await (await pricingModelsRoute.GET()).json();
    assert.equal(pricedCatalog.hellodigi, undefined);
    assert.deepEqual(
      pricedCatalog[providerSyncId].models.map((model: { id: string }) => model.id),
      ["test-model"]
    );
    assert.deepEqual(getSyncedPricing().digipod["test-model"], rate);

    // Newly added OpenAI-compatible node with 0 models
    const acmeOpenai = catalog[newOpenaiCompatId];
    assert.ok(acmeOpenai, "New OpenAI-compatible node must appear even with 0 models");
    assert.equal(acmeOpenai.id, newOpenaiCompatId);
    assert.equal(acmeOpenai.alias, newOpenaiCompatId);
    assert.equal(acmeOpenai.name, "Acme OpenAI Proxy");
    assert.equal(acmeOpenai.authType, "apikey");
    assert.equal(acmeOpenai.format, "openai");
    assert.equal(acmeOpenai.displayPrefix, "acme-openai");
    assert.equal(acmeOpenai.pricingKey, "acme-openai");
    assert.equal(acmeOpenai.modelCount, 0);

    // Newly added Anthropic-compatible node with synced model preserves name, authType, format, pricingKey
    const acmeClaude = catalog[newAnthropicCompatId];
    assert.ok(acmeClaude, "New Anthropic-compatible node must appear");
    assert.equal(acmeClaude.id, newAnthropicCompatId);
    assert.equal(acmeClaude.alias, newAnthropicCompatId);
    assert.equal(acmeClaude.name, "Acme Claude Proxy");
    assert.equal(acmeClaude.authType, "apikey");
    assert.equal(acmeClaude.format, "anthropic");
    assert.equal(acmeClaude.displayPrefix, "acme-claude");
    assert.equal(acmeClaude.pricingKey, "acme-claude");
    assert.equal(acmeClaude.modelCount, 1);

    // PricingTab curation filter matches the DigiPod preset, newly added compatible nodes, and curated built-ins,
    // while filtering out uncurated registry providers.
    const curatedCatalogEntries = Object.entries(catalog).filter(
      ([alias, info]) =>
        curated.isCuratedDashboardProvider(info.id) ||
        curated.isCuratedDashboardProvider(info.displayPrefix || alias)
    );
    const curatedIds = new Set(curatedCatalogEntries.map(([, info]) => info.id));
    assert.equal(curatedIds.has(providerSyncId), true);
    assert.equal(curatedIds.has(newOpenaiCompatId), true);
    assert.equal(curatedIds.has(newAnthropicCompatId), true);
    assert.equal(curatedIds.has("openai"), true);
    assert.equal(curatedIds.has("anthropic"), true);
    assert.equal(curatedIds.has("gemini"), true);
    assert.equal(curatedIds.has("codex"), false);
    assert.equal(curatedIds.has("cursor"), false);

    // Verify PricingTab.tsx wires curation, search fields, and display fields
    const pricingTabSrc = fs.readFileSync(
      path.resolve("src/app/(dashboard)/dashboard/settings/components/PricingTab.tsx"),
      "utf8"
    );
    assert.match(pricingTabSrc, /isCuratedDashboardProvider\(info\.id\)/);
    assert.match(pricingTabSrc, /isCuratedDashboardProvider\(info\.displayPrefix \|\| alias\)/);
    assert.match(pricingTabSrc, /matchesSearch\(provider\.name, searchQuery\)/);
    assert.match(pricingTabSrc, /matchesSearch\(provider\.displayPrefix, searchQuery\)/);
    assert.match(pricingTabSrc, /matchesSearch\(provider\.pricingKey, searchQuery\)/);
    assert.match(pricingTabSrc, /providerId=\{provider\.displayPrefix \|\| provider\.id\}/);

    // Verify PATCH and DELETE /api/pricing notify Gateway BP catalog invalidation
    const mgmtHeaders = {
      Authorization: `Bearer ${process.env.OMNIROUTE_MANAGEMENT_TOKEN}`,
      "Content-Type": "application/json",
    };
    const patchRes = await pricingRoute.PATCH(
      new Request("http://127.0.0.1:20128/api/pricing", {
        method: "PATCH",
        headers: mgmtHeaders,
        body: JSON.stringify({
          digipod: { "deepseek-v4.1-flash": { input: 0.5, output: 1.5 } },
        }),
      })
    );
    assert.equal(patchRes.status, 200);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(invalidateCalls.length, 1);

    const deleteRes = await pricingRoute.DELETE(
      new Request("http://127.0.0.1:20128/api/pricing?provider=digipod", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${process.env.OMNIROUTE_MANAGEMENT_TOKEN}` },
      })
    );
    assert.equal(deleteRes.status, 200);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(invalidateCalls.length, 2);
  } finally {
    globalThis.fetch = origFetch;
    delete process.env.GATEWAY_BP_INTERNAL_URL;
    delete process.env.GATEWAY_BP_OIDC_TOKEN_URL;
    delete process.env.GATEWAY_BP_OIDC_CLIENT_ID;
    delete process.env.GATEWAY_BP_OIDC_CLIENT_SECRET;
    coreDb.resetDbInstance();
  }
});
