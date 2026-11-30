export type PoolClass = "hellodigi" | "direct_usd";

export interface PoolHomogeneityResult {
  valid: boolean;
  poolClass?: PoolClass;
  classes: PoolClass[];
  code?: "COMBO_AUTO_TARGET_FORBIDDEN" | "COMBO_MIXED_POOL_FORBIDDEN";
  error?: string;
}

function extractModelString(step: unknown): string | null {
  if (typeof step === "string") {
    const trimmed = step.trim();
    return trimmed || null;
  }
  if (step && typeof step === "object") {
    const rec = step as Record<string, unknown>;
    if (typeof rec.model === "string" && rec.model.trim()) return rec.model.trim();
    if (typeof rec.id === "string" && rec.id.trim()) return rec.id.trim();
  }
  return null;
}

export function isAutoVirtualModel(modelStr: string): boolean {
  const lower = modelStr.trim().toLowerCase();
  return lower === "auto" || lower.startsWith("auto/") || lower.startsWith("auto:");
}

export function classifyModelPoolClass(
  modelStr: string,
  hellodigiPrefixes: Iterable<string> = [
    "provider-sync",
    "tenant-sync",
    "hellodigi",
    "digipod",
    "digiroute",
  ]
): PoolClass {
  const prefixSet = new Set(
    Array.from(hellodigiPrefixes, (p) => p.trim().toLowerCase()).filter(Boolean)
  );
  if (prefixSet.size === 0) {
    prefixSet.add("provider-sync");
    prefixSet.add("tenant-sync");
    prefixSet.add("hellodigi");
    prefixSet.add("digipod");
    prefixSet.add("digiroute");
  }
  const lower = modelStr.trim().toLowerCase();
  const slashIdx = lower.indexOf("/");
  const prefix = slashIdx >= 0 ? lower.slice(0, slashIdx) : lower;
  return prefixSet.has(prefix) ? "hellodigi" : "direct_usd";
}

export function resolveHellodigiPrefixesFromDb(): string[] {
  const prefixes = new Set<string>([
    "provider-sync",
    "tenant-sync",
    "hellodigi",
    "digipod",
    "digiroute",
  ]);
  const configuredProfile = process.env.GATEWAY_BP_TENANT_SYNC_PROFILE_ID?.trim().toLowerCase();
  if (configuredProfile) {
    prefixes.add(configuredProfile);
  }
  try {
    const { getDbInstance } = require("@/lib/db/core");
    const db = getDbInstance();
    const nodes = db
      .prepare("SELECT id, prefix, name, base_url FROM provider_nodes")
      .all() as Array<{ id?: string; prefix?: string; name?: string; base_url?: string }>;
    for (const node of nodes) {
      const hint =
        `${node.id || ""} ${node.prefix || ""} ${node.name || ""} ${node.base_url || ""}`.toLowerCase();
      if (
        hint.includes("provider-sync") ||
        hint.includes("tenant-sync") ||
        hint.includes("hellodigi") ||
        hint.includes("digipod") ||
        hint.includes("digiroute")
      ) {
        if (node.prefix) prefixes.add(String(node.prefix).trim().toLowerCase());
        if (node.id) prefixes.add(String(node.id).trim().toLowerCase());
      }
    }
  } catch {
    // DB uninitialized in pure unit test — default prefixes apply.
  }
  return [...prefixes];
}

export function validateComboPoolHomogeneity(
  models: unknown[],
  hellodigiPrefixes: Iterable<string> = [
    "provider-sync",
    "tenant-sync",
    "hellodigi",
    "digipod",
    "digiroute",
  ]
): PoolHomogeneityResult {
  const classes = new Set<PoolClass>();
  for (const step of models) {
    const modelStr = extractModelString(step);
    if (!modelStr) continue;
    if (isAutoVirtualModel(modelStr)) {
      return {
        valid: false,
        classes: [...classes],
        code: "COMBO_AUTO_TARGET_FORBIDDEN",
        error: `Virtual auto model "${modelStr}" cannot be included in a BP Batam combo`,
      };
    }
    classes.add(classifyModelPoolClass(modelStr, hellodigiPrefixes));
  }

  const classList = [...classes];
  if (classList.length > 1) {
    return {
      valid: false,
      classes: classList,
      code: "COMBO_MIXED_POOL_FORBIDDEN",
      error:
        "Combo cannot mix Provider Sync pool models and Direct USD provider models; create separate combos per pool class",
    };
  }

  return {
    valid: true,
    poolClass: classList[0] ?? "direct_usd",
    classes: classList,
  };
}
