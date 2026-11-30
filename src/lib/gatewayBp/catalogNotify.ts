import { fetchGatewayBpJson, getGatewayBpConfig } from "./oidcClient";

/**
 * Non-blocking notification to Gateway BP so `/api/bpbatam/offers` and
 * Control Panel catalog reflect OmniRoute provider/model/combo updates immediately.
 */
export async function notifyGatewayBpCatalogChanged(): Promise<void> {
  const cfg = getGatewayBpConfig();
  if (!cfg) return;
  try {
    await fetchGatewayBpJson(cfg, "/api/bpbatam/catalog/invalidate", { method: "POST" });
  } catch (err) {
    console.warn(
      "[GatewayBP] Catalog invalidation hook failed (non-fatal):",
      err instanceof Error ? err.message : String(err)
    );
  }
}
