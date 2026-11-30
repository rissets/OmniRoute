import { NextResponse } from "next/server";
import { requireManagementAuth } from "@/lib/api/requireManagementAuth";
import { fetchGatewayBpJson, getGatewayBpConfig } from "@/lib/gatewayBp/oidcClient";
import { getProviderPrefixIndex } from "@/lib/providerNodePrefixes";
import { getProviderConnections } from "@/lib/db/providers";
import { buildModelSyncInternalHeaders } from "@/shared/services/modelSyncScheduler";
import { syncPricingFromSources } from "@/lib/pricingSync";
import { POST as syncModels } from "../providers/[id]/sync-models/route";

/**
 * GET /api/operator-pool
 * Server-to-server OIDC proxy reading Gateway BP's Provider Sync tenant-sync
 * operator pool view + read-only Control Panel provider-pools snapshot.
 */
export async function GET(request: Request) {
  const authError = await requireManagementAuth(request, { alwaysRequireAuth: true });
  if (authError) return authError;

  const cfg = getGatewayBpConfig();
  if (!cfg) {
    return NextResponse.json(
      {
        configured: false,
        hellodigi: null,
        tenantSyncConfig: null,
        providerPools: null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const [hdRes, cfgRes, poolsRes] = await Promise.allSettled([
      fetchGatewayBpJson(cfg, "/api/bpbatam/tenant-sync?view=operator-pool"),
      fetchGatewayBpJson(cfg, "/api/bpbatam/tenant-sync/config"),
      fetchGatewayBpJson(cfg, "/api/bpbatam/billing/provider-pools"),
    ]);

    return NextResponse.json(
      {
        configured: true,
        hellodigi:
          hdRes.status === "fulfilled" && hdRes.value.status === 200 ? hdRes.value.data : null,
        tenantSyncConfig:
          cfgRes.status === "fulfilled" && cfgRes.value.status === 200 ? cfgRes.value.data : null,
        providerPools:
          poolsRes.status === "fulfilled" && poolsRes.value.status === 200
            ? poolsRes.value.data
            : null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        configured: true,
        error: err instanceof Error ? err.message : "Failed to query Gateway BP",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}

/**
 * POST /api/operator-pool
 * Syncs DigiPod's tenant pool, model inventory and pricing, or updates tenant-sync config.
 * Direct USD / provider pool top-ups remain strictly owned by Control Panel (/console).
 */
export async function POST(request: Request) {
  const authError = await requireManagementAuth(request, { alwaysRequireAuth: true });
  if (authError) return authError;

  const cfg = getGatewayBpConfig();
  if (!cfg) {
    return NextResponse.json(
      { error: "Gateway BP integration is not configured" },
      { status: 503 }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid JSON object" }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";
  if (action === "pull") {
    const { prefixToNode } = await getProviderPrefixIndex();
    const provider = prefixToNode.get("digipod") ?? prefixToNode.get("hellodigi");
    const connections = provider
      ? await getProviderConnections({ provider, isActive: true }, undefined, undefined, ["id"])
      : [];
    if (connections.length === 0) {
      return NextResponse.json(
        { error: "Tambahkan koneksi DigiPod aktif sebelum sinkronisasi." },
        { status: 409 }
      );
    }

    try {
      const res = await fetchGatewayBpJson(cfg, "/api/bpbatam/tenant-sync/pull", {
        method: "POST",
      });
      const failures: string[] = [];
      if (res.status !== 200)
        failures.push(`Pool DigiPod gagal disinkronkan (HTTP ${res.status}).`);
      let syncedModels = 0;
      for (const { id } of connections) {
        const response = await syncModels(
          new Request(request.url, { method: "POST", headers: buildModelSyncInternalHeaders() }),
          { params: Promise.resolve({ id: String(id) }) }
        );
        const result = await response.json();
        if (!response.ok || !(result.syncedModels > 0)) {
          failures.push(
            response.ok
              ? "DigiPod tidak mengembalikan model."
              : `Katalog DigiPod gagal disinkronkan (HTTP ${response.status}).`
          );
        } else {
          syncedModels += result.syncedModels;
        }
      }
      if (res.status === 200) {
        const pricing = await syncPricingFromSources({ sources: ["gateway_bp"] });
        if (!pricing.success) failures.push("Tarif DigiPod gagal dimuat dari Gateway BP.");
      }
      return NextResponse.json(
        { synced_models: syncedModels, ...(failures.length ? { error: failures.join(" ") } : {}) },
        { status: failures.length ? 502 : 200 }
      );
    } catch {
      return NextResponse.json(
        { error: "Gagal menghubungi layanan sinkronisasi DigiPod." },
        { status: 502 }
      );
    }
  }

  if (action === "config") {
    const payload =
      body.config && typeof body.config === "object" && !Array.isArray(body.config)
        ? body.config
        : body;
    const res = await fetchGatewayBpJson(cfg, "/api/bpbatam/tenant-sync/config", {
      method: "POST",
      body: payload,
    });
    return NextResponse.json(res.data, { status: res.status });
  }

  return NextResponse.json(
    {
      error:
        "Unsupported action. Only DigiPod 'pull' and 'config' are permitted here; manage pool top-ups in Control Panel.",
    },
    { status: 400 }
  );
}
