import test from "node:test";
import assert from "node:assert/strict";

process.env.GATEWAY_BP_INTERNAL_URL = "http://gateway-bp.test:8090";
process.env.GATEWAY_BP_OIDC_TOKEN_URL =
  "http://identity.test/realms/bpbatam/protocol/openid-connect/token";
process.env.GATEWAY_BP_OIDC_CLIENT_ID = "bpbatam-omniroute-ui";
process.env.GATEWAY_BP_OIDC_CLIENT_SECRET = "gateway-bp-pricing-test-secret";

const originalFetch = globalThis.fetch;

test.after(() => {
  globalThis.fetch = originalFetch;
  delete process.env.GATEWAY_BP_INTERNAL_URL;
  delete process.env.GATEWAY_BP_OIDC_TOKEN_URL;
  delete process.env.GATEWAY_BP_OIDC_CLIENT_ID;
  delete process.env.GATEWAY_BP_OIDC_CLIENT_SECRET;
});

const MODEL_PRICES = {
  models: [
    {
      model_id: "hellodigi/claude-fable-5.2",
      provider_profile_id: "hellodigi",
      input_nano_usd_per_1m: 5_600_000_000,
      output_nano_usd_per_1m: 28_000_000_000,
      cache_read_nano_usd_per_1m: 1_400_000_000,
      active: true,
    },
    {
      model_id: "hellodigi/retired-model",
      provider_profile_id: "hellodigi",
      input_nano_usd_per_1m: 1_000_000_000,
      output_nano_usd_per_1m: 2_000_000_000,
      cache_read_nano_usd_per_1m: 0,
      active: false,
    },
    {
      model_id: "hellodigi/free-model",
      provider_profile_id: "hellodigi",
      input_nano_usd_per_1m: 0,
      output_nano_usd_per_1m: 0,
      cache_read_nano_usd_per_1m: 0,
    },
  ],
};

function mockGatewayBpFetch(status = 200) {
  return (async (input: RequestInfo | URL) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith("/protocol/openid-connect/token")) {
      return Response.json({ access_token: "oidc-pricing-test-token", expires_in: 300 });
    }
    if (url.endsWith("/api/bpbatam/billing/model-prices")) {
      return status === 200 ? Response.json(MODEL_PRICES) : new Response("boom", { status });
    }
    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;
}

test("gateway_bp source syncs Gateway BP nano-USD tariffs into the hellodigi pricing namespace", async () => {
  globalThis.fetch = mockGatewayBpFetch();

  const { syncPricingFromSources } = await import("../../src/lib/pricingSync.ts");
  const result = await syncPricingFromSources({ sources: ["gateway_bp"], dryRun: true });

  assert.equal(result.success, true, result.error);
  assert.equal(result.source, "gateway_bp");
  const pricing = result.data ?? {};
  const hellodigi = pricing.hellodigi;
  assert.ok(hellodigi, "expected hellodigi provider bucket");

  // nano-USD per 1M → USD per 1M
  assert.equal(hellodigi["hellodigi/claude-fable-5.2"].input, 5.6);
  assert.equal(hellodigi["hellodigi/claude-fable-5.2"].output, 28);
  assert.equal(hellodigi["hellodigi/claude-fable-5.2"].cached, 1.4);
  // Bare alias resolves the id models actually request.
  assert.deepEqual(hellodigi["claude-fable-5.2"], hellodigi["hellodigi/claude-fable-5.2"]);

  // Inactive and zero-rate rows are skipped.
  assert.equal(hellodigi["hellodigi/retired-model"], undefined);
  assert.equal(hellodigi["hellodigi/free-model"], undefined);
});

test("gateway_bp source is a no-op when Gateway BP is not configured", async () => {
  const savedUrl = process.env.GATEWAY_BP_INTERNAL_URL;
  delete process.env.GATEWAY_BP_INTERNAL_URL;
  globalThis.fetch = (async () => {
    throw new Error("gateway_bp must not hit the network when unconfigured");
  }) as typeof fetch;

  try {
    const { syncPricingFromSources } = await import("../../src/lib/pricingSync.ts");
    const result = await syncPricingFromSources({ sources: ["gateway_bp"], dryRun: true });
    assert.equal(result.success, true, result.error);
    assert.equal(result.modelCount, 0);
    assert.deepEqual(result.data, {});
  } finally {
    process.env.GATEWAY_BP_INTERNAL_URL = savedUrl;
  }
});

test("gateway_bp reports non-200 model-prices responses as a failed sync", async () => {
  globalThis.fetch = mockGatewayBpFetch(503);

  const { getSyncedPricing, saveSyncedPricing, syncPricingFromSources } =
    await import("../../src/lib/pricingSync.ts");
  const rate = { input: 0.5, output: 1 };
  saveSyncedPricing({ openai: { "gpt-test": rate } });
  globalThis.fetch = mockGatewayBpFetch();
  assert.equal((await syncPricingFromSources({ sources: ["gateway_bp"] })).success, true);
  globalThis.fetch = mockGatewayBpFetch(503);
  const result = await syncPricingFromSources({ sources: ["gateway_bp"] });

  assert.deepEqual(getSyncedPricing().openai["gpt-test"], rate);
  assert.equal(getSyncedPricing().digipod["claude-fable-5.2"].output, 28);
  assert.equal(result.success, false);
  assert.equal(result.modelCount, 0);
  assert.match(result.error ?? "", /HTTP 503/);
});
