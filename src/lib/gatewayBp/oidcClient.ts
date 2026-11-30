/**
 * Server-to-server OIDC client_credentials client for Gateway BP.
 *
 * Mirrors `config/litellm/ui_proxy.py`: obtains short-lived machine tokens from
 * Keycloak/B-Pass (`GATEWAY_BP_OIDC_TOKEN_URL`) and never leaks tokens/secrets
 * to browser responses.
 */

export interface GatewayBpConfig {
  baseUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
}

let cachedToken: { token: string; expiresAtMs: number; cacheKey: string } | null = null;

export function getGatewayBpConfig(
  env: Readonly<Record<string, string | undefined>> = process.env
): GatewayBpConfig | null {
  const baseUrl = (env.GATEWAY_BP_INTERNAL_URL || env.BPBATAM_GATEWAY_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const tokenUrl = (env.GATEWAY_BP_OIDC_TOKEN_URL || "").trim();
  const clientId = (env.GATEWAY_BP_OIDC_CLIENT_ID || "bpbatam-omniroute-ui").trim();
  const clientSecret = (env.GATEWAY_BP_OIDC_CLIENT_SECRET || "").trim();
  if (!baseUrl || !tokenUrl || !clientId || !clientSecret) {
    return null;
  }
  return { baseUrl, tokenUrl, clientId, clientSecret };
}

export async function getGatewayBpAccessToken(cfg: GatewayBpConfig): Promise<string> {
  const cacheKey = `${cfg.tokenUrl}|${cfg.clientId}`;
  const now = Date.now();
  if (cachedToken && cachedToken.cacheKey === cacheKey && cachedToken.expiresAtMs - now > 15_000) {
    return cachedToken.token;
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });
  const res = await fetch(cfg.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new Error(`OIDC token request failed (${res.status})`);
  }
  const data = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
  const token = typeof data.access_token === "string" ? data.access_token.trim() : "";
  if (!token) {
    throw new Error("OIDC token response missing access_token");
  }
  const expiresInSec =
    typeof data.expires_in === "number" && Number.isFinite(data.expires_in) ? data.expires_in : 60;
  cachedToken = {
    token,
    expiresAtMs: now + Math.max(30, expiresInSec) * 1000,
    cacheKey,
  };
  return token;
}

export async function fetchGatewayBpJson(
  cfg: GatewayBpConfig,
  path: string,
  init: { method?: string; body?: unknown } = {}
): Promise<{ status: number; data: unknown }> {
  const token = await getGatewayBpAccessToken(cfg);
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  const reqInit: RequestInit = {
    method: init.method || "GET",
    headers,
    signal: AbortSignal.timeout(5000),
  };
  if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
    reqInit.body = JSON.stringify(init.body);
  }
  const res = await fetch(`${cfg.baseUrl}${cleanPath}`, reqInit);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  return { status: res.status, data };
}

export function _resetGatewayBpTokenCacheForTest(): void {
  cachedToken = null;
}
