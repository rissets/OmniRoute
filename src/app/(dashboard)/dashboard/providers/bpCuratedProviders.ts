export const CURATED_APIKEY_PROVIDER_IDS: ReadonlySet<string> = new Set([
  "openai",
  "anthropic",
  "gemini",
]);

export const PROVIDER_SYNC_DEFAULT_NODE = {
  id: "openai-compatible-chat-digipod",
  name: "DigiPod",
  prefix: "digipod",
  type: "openai-compatible" as const,
  apiType: "chat" as const,
  baseUrl: "https://api-ai.digipod.id/v1",
};

export const HELLODIGI_DEFAULT_NODE = PROVIDER_SYNC_DEFAULT_NODE;

export function isCuratedDashboardProvider(providerId: string): boolean {
  const normalized = (providerId || "").trim().toLowerCase();
  if (!normalized) return false;
  if (CURATED_APIKEY_PROVIDER_IDS.has(normalized)) return true;
  if (
    normalized.startsWith("openai-compatible-") ||
    normalized.startsWith("anthropic-compatible-")
  ) {
    return true;
  }
  return normalized === "provider-sync" || normalized === "hellodigi" || normalized === "digipod";
}

export function filterCuratedProviderEntries<T extends { providerId: string }>(
  entries: readonly T[]
): T[] {
  return entries.filter((entry) => isCuratedDashboardProvider(entry.providerId));
}

export function isCuratedSummaryCategoryVisible(
  categoryKey: string | null,
  statTotal: number
): boolean {
  return (
    categoryKey === null ||
    categoryKey === "apikey" ||
    categoryKey === "compatible" ||
    statTotal > 0
  );
}
