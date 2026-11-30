import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "omniroute-o1-"));
process.env.DATA_DIR = TEST_DATA_DIR;
process.env.DISABLE_SQLITE_AUTO_BACKUP = "true";
process.env.INITIAL_PASSWORD = "o1-operator-password";
process.env.OMNIROUTE_INFERENCE_KEY = "sk-o1-inference-only-secret";
process.env.OMNIROUTE_MANAGEMENT_TOKEN = "mgmt-o1-management-only-secret";

test.after(() => {
  fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  delete process.env.INITIAL_PASSWORD;
  delete process.env.OMNIROUTE_INFERENCE_KEY;
  delete process.env.OMNIROUTE_MANAGEMENT_TOKEN;
});

test("legacy bpbatam files and migrations are removed", () => {
  assert.equal(fs.existsSync("src/app/api/bpbatam-pool/route.ts"), false);
  assert.equal(fs.existsSync("src/app/api/bpbatam"), false);
  assert.equal(fs.existsSync("src/app/(dashboard)/dashboard/bpbatam"), false);
  assert.equal(fs.existsSync("src/app/(dashboard)/dashboard/BpBatamServiceBanner.tsx"), false);
  assert.equal(fs.existsSync("src/lib/bpbatam"), false);
  assert.equal(fs.existsSync("src/lib/db/bpbatam.ts"), false);
  assert.equal(fs.existsSync("src/lib/db/migrations/213_bpbatam_token_accounts.sql"), false);
});

test("sidebarVisibility removes bpbatam-pool and filters non-router items", async () => {
  const sv = await import("../../src/shared/constants/sidebarVisibility.ts");
  assert.equal((sv.HIDEABLE_SIDEBAR_ITEM_IDS as readonly string[]).includes("bpbatam-pool"), false);
  const allIds = sv.SIDEBAR_SECTIONS.flatMap((s) => sv.getSectionItems(s).map((i) => i.id));
  assert.equal(allIds.includes("bpbatam-pool" as never), false);

  assert.equal(sv.isRouterOnlySidebarItemAllowed("providers"), true);
  assert.equal(sv.isRouterOnlySidebarItemAllowed("model-catalog"), true);
  assert.equal(sv.isRouterOnlySidebarItemAllowed("combos"), true);
  assert.equal(sv.isRouterOnlySidebarItemAllowed("costs-pricing"), true);
  assert.equal(sv.isRouterOnlySidebarItemAllowed("costs"), true);
  assert.equal(sv.isRouterOnlySidebarItemAllowed("analytics"), true);
  assert.equal(sv.isRouterOnlySidebarItemAllowed("analytics-combo-health"), true);
  assert.equal(sv.isRouterOnlySidebarItemAllowed("audit"), true);
  assert.equal(sv.isRouterOnlySidebarItemAllowed("health"), true);
  assert.equal(sv.isRouterOnlySidebarItemAllowed("logs"), true);

  for (const blocked of [
    "cli-code",
    "mcp",
    "a2a",
    "translator",
    "leaderboard",
    "api-manager",
    "quota",
    "context-caveman",
    "webhooks",
    "batch",
    "radar",
    "audit-mcp",
    "audit-a2a",
    "analytics-utilization",
    "analytics-evals",
    "costs-budget",
  ]) {
    assert.equal(sv.isRouterOnlySidebarItemAllowed(blocked), false, `${blocked} must be hidden`);
  }
});

test("routerOnlyGateResponse blocks legacy bpbatam and non-router surfaces while allowing router routes", async () => {
  const { routerOnlyGateResponse } = await import("../../src/lib/system/routerOnlyGate.ts");

  for (const blockedPath of [
    "/api/bpbatam-pool",
    "/api/bpbatam/offers",
    "/dashboard/bpbatam",
    "/dashboard/cli-code",
    "/dashboard/mcp",
    "/dashboard/translator",
    "/dashboard/gamification/admin",
    "/dashboard/api-manager",
    "/dashboard/quota",
    "/dashboard/system/1proxy",
    "/dashboard/system/mitm-proxy",
    "/dashboard/auto-combo",
    "/dashboard/limits",
    "/dashboard/relay",
    "/dashboard/usage",
    "/api/keys",
    "/api/quota/pools",
    "/api/mcp/tools",
    "/api/a2a/tasks",
    "/api/translator/send",
    "/api/gamification/profile",
    "/api/webhooks",
    "/api/batches",
    "/dashboard/audit/mcp",
    "/dashboard/analytics/utilization",
    "/api/v1/registered-keys",
    "/api/v1/quotas",
    "/v1/registered-keys",
    "/v1/quotas",
    "/a2a",
  ]) {
    const res = routerOnlyGateResponse(blockedPath);
    assert.ok(res, `Expected block response for ${blockedPath}`);
    assert.ok(res.status === 403 || res.status === 404, `Expected 403/404 for ${blockedPath}`);
  }

  for (const allowedPath of [
    "/home",
    "/dashboard/providers",
    "/dashboard/models",
    "/dashboard/combos",
    "/dashboard/costs/pricing",
    "/dashboard/costs",
    "/dashboard/analytics",
    "/dashboard/analytics/combo-health",
    "/dashboard/audit",
    "/dashboard/health",
    "/dashboard/logs",
    "/dashboard/system/proxy",
    "/api/providers",
    "/api/compliance/audit-log",
    "/api/usage/analytics",
    "/api/usage/combo-health-dashboard",
    "/api/monitoring/health",
    "/api/combos",
    "/api/pricing",
    "/api/v1/models",
    "/api/v1/chat/completions",
    "/api/v1/embeddings",
    "/api/v1/rerank",
    "/api/v1/images/generations",
    "/api/v1/audio/speech",
    "/v1/chat/completions",
    "/api/health/ping",
    "/api/auth/login",
    "/api/settings",
  ]) {
    const res = routerOnlyGateResponse(allowedPath);
    assert.equal(res, null, `Expected ${allowedPath} to remain allowed`);
  }
});

test("management token vs inference key separation is strictly enforced", async () => {
  const { requireManagementAuth } = await import("../../src/lib/api/requireManagementAuth.ts");
  const { enforceClientApiRouteAuth } =
    await import("../../src/shared/utils/clientApiRouteAuth.ts");
  const { getModelCatalogAuthRejection } =
    await import("../../src/app/api/v1/models/catalogRequest.ts");
  const { getApiKeyMetadata } = await import("../../src/lib/db/apiKeys.ts");

  const infKey = process.env.OMNIROUTE_INFERENCE_KEY!;
  const mgmtToken = process.env.OMNIROUTE_MANAGEMENT_TOKEN!;

  // Inference key: allowed on /api/v1/*, rejected on management APIs
  const infChatAuth = await enforceClientApiRouteAuth(
    new Request("http://omniroute:20128/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${infKey}` },
    })
  );
  assert.equal(infChatAuth, null);

  const infMeta = await getApiKeyMetadata(infKey);
  assert.ok(infMeta);
  assert.deepEqual(infMeta.scopes, []);

  const infOnProviders = await requireManagementAuth(
    new Request("http://omniroute:20128/api/providers", {
      headers: { Authorization: `Bearer ${infKey}` },
    })
  );
  assert.equal(infOnProviders?.status, 403);

  // Management token: allowed on management & /api/v1/models (even non-loopback Docker bridge), rejected on /api/v1/chat/completions
  const mgmtOnProviders = await requireManagementAuth(
    new Request("http://omniroute:20128/api/providers", {
      headers: { Authorization: `Bearer ${mgmtToken}` },
    })
  );
  assert.equal(mgmtOnProviders, null);

  const mgmtOnModels = await getModelCatalogAuthRejection(
    new Request("http://omniroute:20128/api/v1/models", {
      headers: { Authorization: `Bearer ${mgmtToken}` },
    }),
    {},
    {}
  );
  assert.equal(mgmtOnModels, null);

  const mgmtOnInference = await enforceClientApiRouteAuth(
    new Request("http://omniroute:20128/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${mgmtToken}` },
    })
  );
  assert.equal(mgmtOnInference?.status, 401);
});

test("fresh SQLite init succeeds without bp_* tables", async () => {
  const core = await import("../../src/lib/db/core.ts");
  core.resetDbInstance();
  const db = core.getDbInstance();
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'bp_%'")
    .all() as Array<{ name: string }>;
  assert.deepEqual(tables, []);
  core.resetDbInstance();
});

test("src/proxy.ts proxy() enforces routerOnlyGateResponse on blocked routes", async () => {
  const { NextRequest } = await import("next/server");
  const { proxy } = await import("../../src/proxy.ts");
  for (const urlPath of [
    "/api/bpbatam-pool",
    "/api/bpbatam/offers",
    "/dashboard/bpbatam",
    "/dashboard/cli-code",
    "/api/keys",
  ]) {
    const req = new NextRequest(`http://localhost:20128${urlPath}`);
    const res = await proxy(req);
    assert.ok(res.status === 403 || res.status === 404, `Expected 403/404 for ${urlPath}`);
  }
});
