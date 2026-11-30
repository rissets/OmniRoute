/**
 * Router-only surface gate for BP Batam AI Gateway (`bproute-omni`).
 *
 * Blocks removed `bpbatam-pool` / legacy `/api/bpbatam/*` paths and upstream
 * non-router modules (CLI tools, gamification, translator, A2A/ACP, MCP,
 * compression/context engines, internal virtual keys/quotas/radar/batches)
 * with 403/404 responses at the centralized `src/proxy.ts` boundary.
 *
 * Kept dependency-free (no Node built-ins, no DB) for Next.js proxy runtime.
 */

const BLOCKED_EXACT_OR_PREFIX_UI: readonly string[] = [
  "/dashboard/bpbatam",
  "/dashboard/providers/services",
  "/dashboard/cli-code",
  "/dashboard/cli-agents",
  "/dashboard/acp-agents",
  "/dashboard/cloud-agents",
  "/dashboard/conductor",
  "/dashboard/orchestration",
  "/dashboard/tools",
  "/dashboard/discovery",
  "/dashboard/api-endpoints",
  "/dashboard/webhooks",
  "/dashboard/log-export",
  "/dashboard/endpoint",
  "/dashboard/api-manager",
  "/dashboard/quota",
  "/dashboard/context",
  "/dashboard/compression",
  "/dashboard/translator",
  "/dashboard/playground",
  "/dashboard/search-tools",
  "/dashboard/memory",
  "/dashboard/agent-skills",
  "/dashboard/chaos",
  "/dashboard/omni-skills",
  "/dashboard/mcp",
  "/dashboard/a2a",
  "/dashboard/plugins",
  "/dashboard/leaderboard",
  "/dashboard/profile",
  "/dashboard/tokens",
  "/dashboard/gamification",
  "/dashboard/free-tiers",
  "/dashboard/free-provider-rankings",
  "/dashboard/radar",
  "/dashboard/costs/budget",
  "/dashboard/costs/quota-share",
  "/dashboard/batch",
  "/dashboard/cache",
  "/dashboard/media-providers",
  "/dashboard/analytics/evals",
  "/dashboard/analytics/search",
  "/dashboard/analytics/utilization",
  "/dashboard/analytics/compression",
  "/dashboard/analytics/cache-health",
  "/dashboard/activity",
  "/dashboard/provider-stats",
  "/dashboard/conversations",
  "/dashboard/audit/mcp",
  "/dashboard/audit/a2a",
  "/dashboard/settings/ai",
  "/dashboard/settings/modality-bridge",
  "/dashboard/settings/advanced",
  "/dashboard/settings/access-tokens",
  "/dashboard/settings/feature-flags",
  "/dashboard/settings/cache",
  "/dashboard/system/1proxy",
  "/dashboard/system/mitm-proxy",
  "/dashboard/auto-combo",
  "/dashboard/limits",
  "/dashboard/relay",
  "/dashboard/usage",
  "/a2a",
];

const BLOCKED_EXACT_OR_PREFIX_API: readonly string[] = [
  "/api/bpbatam-pool",
  "/api/bpbatam",
  "/api/keys",
  "/api/quota",
  "/api/cli",
  "/api/cli-tools",
  "/api/a2a",
  "/api/acp",
  "/api/agent-skills",
  "/api/conductor",
  "/api/mcp",
  "/api/memory",
  "/api/skills",
  "/api/github-skills",
  "/api/cloud",
  "/api/discovery",
  "/api/chaos",
  "/api/evals",
  "/api/translator",
  "/api/playground",
  "/api/search",
  "/api/gamification",
  "/api/radar",
  "/api/free-tier",
  "/api/free-models",
  "/api/free-provider-rankings",
  "/api/compression",
  "/api/context",
  "/api/webhooks",
  "/api/batches",
  "/api/tunnels",
  "/api/vnc-session",
  "/api/telegram",
  "/api/services",
  "/api/log-export",
  "/api/issue-agent",
  "/api/plugins",
  "/api/copilot",
  "/api/cursor-cli",
  "/api/version-manager",
  "/api/headroom",
  "/api/local",
  "/api/upstream-proxy",
  "/api/relay",
  "/api/dahl",
  "/api/tools",
  "/api/middleware",
  "/api/modality-bridge",
  "/api/db-backups",
  "/api/v1/registered-keys",
  "/api/v1/quotas",
  "/api/v1/accounts",
  "/api/v1/agents",
  "/api/v1/alpha",
  "/api/v1/batches",
  "/api/v1/files",
  "/api/v1/issues",
  "/api/v1/me",
  "/api/v1/muse-code",
  "/api/v1/relay",
  "/api/v1/search",
  "/api/v1/session-leases",
  "/api/v1/video-bridge",
  "/api/v1/vscode",
  "/api/v1/web",
  "/api/v1/ws",
];

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function normalizeForGate(rawPath: string): string {
  let path = (rawPath || "/").trim();
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  const lower = path.toLowerCase();
  if (lower === "/v1" || lower.startsWith("/v1/")) {
    return `/api${lower}`;
  }
  return lower;
}

export function routerOnlyGateResponse(rawPath: string): Response | null {
  const path = normalizeForGate(rawPath);

  for (const prefix of BLOCKED_EXACT_OR_PREFIX_UI) {
    if (matchesPrefix(path, prefix)) {
      return Response.json(
        {
          error: { code: "SURFACE_DISABLED", message: "Route is disabled in BP Batam AI Gateway" },
        },
        { status: 404 }
      );
    }
  }

  for (const prefix of BLOCKED_EXACT_OR_PREFIX_API) {
    if (matchesPrefix(path, prefix)) {
      const status = prefix === "/api/bpbatam-pool" || prefix === "/api/bpbatam" ? 404 : 403;
      return Response.json(
        {
          error: {
            code: "SURFACE_DISABLED",
            message: "Endpoint is disabled in BP Batam AI Gateway",
          },
        },
        { status }
      );
    }
  }

  return null;
}
