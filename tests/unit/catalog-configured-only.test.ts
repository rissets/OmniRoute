import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// The Models page must list only models the operator can actually reach: a fresh
// install has no provider connections, so ?configuredOnly=true has to collapse the
// registry-wide listing (hundreds of providers) to nothing instead of advertising
// providers this deployment cannot route.

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-configured-only-"));
Object.assign(process.env, {
  DATA_DIR: dataDir,
  API_KEY_SECRET: "catalog-configured-only-fixture-secret",
  DISABLE_SQLITE_AUTO_BACKUP: "true",
  APP_LOG_TO_FILE: "false",
});

const core = await import("../../src/lib/db/core.ts");
const settings = await import("../../src/lib/db/settings.ts");
const { GET } = await import("../../src/app/api/models/catalog/route.ts");

test.after(() => {
  core.resetDbInstance();
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function catalogIds(query: string): Promise<string[]> {
  const response = await GET(new Request(`http://localhost/api/models/catalog${query}`));
  assert.equal(response.status, 200);
  const body = (await response.json()) as { catalog: Record<string, { models: unknown[] }> };
  return Object.values(body.catalog).flatMap((bucket) =>
    bucket.models.flatMap((model) =>
      typeof (model as { id?: unknown }).id === "string" ? [(model as { id: string }).id] : []
    )
  );
}

test("configuredOnly=true hides providers with no connection from the model catalog", async () => {
  await settings.updateSettings({
    requireLogin: false,
    requireAuthForModels: false,
    hideAutoCombos: true,
    hideNoThinkVariants: true,
  });

  const unconfigured = await catalogIds("");
  assert.ok(unconfigured.length > 0, "registry catalog must advertise models for a full listing");

  assert.deepEqual(await catalogIds("?configuredOnly=true"), []);
});
