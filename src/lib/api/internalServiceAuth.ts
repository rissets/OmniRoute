import { readFileSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { AUTHZ_HEADER_PEER_LOCALITY } from "@/server/authz/headers";

export const INTERNAL_SERVICE_AUTH_HEADER = "x-omniroute-internal-service-token";
export const MANAGEMENT_TOKEN_HEADER = "x-omniroute-management-token";

function readTokenValue(inlineEnv: string, fileEnv: string): string {
  const inlineToken = process.env[inlineEnv]?.trim();
  if (inlineToken) return inlineToken;

  const tokenFile = process.env[fileEnv]?.trim();
  if (!tokenFile) return "";

  try {
    return readFileSync(tokenFile, "utf8").trim();
  } catch {
    return "";
  }
}

function configuredToken(): string {
  return readTokenValue(
    "OMNIROUTE_INTERNAL_SERVICE_TOKEN",
    "OMNIROUTE_INTERNAL_SERVICE_TOKEN_FILE"
  );
}

function configuredManagementToken(): string {
  const token = readTokenValue("OMNIROUTE_MANAGEMENT_TOKEN", "OMNIROUTE_MANAGEMENT_TOKEN_FILE");
  if (!token) return "";
  // Fail closed if management token collides with any inference key.
  for (const envName of ["OMNIROUTE_INFERENCE_KEY", "OMNIROUTE_RAG_KEY", "OMNIROUTE_MEETING_KEY"]) {
    const inf = process.env[envName]?.trim();
    if (inf && inf === token) return "";
  }
  return token;
}

function constantTimeMatch(provided: string, expected: string): boolean {
  if (!expected || !provided || expected.length !== provided.length) return false;
  return timingSafeEqual(Buffer.from(provided, "utf8"), Buffer.from(expected, "utf8"));
}

export function isManagementBearerTokenRequest(request?: Request | null): boolean {
  if (!request?.headers) return false;
  const expected = configuredManagementToken();
  if (!expected) return false;

  const explicit = request.headers.get(MANAGEMENT_TOKEN_HEADER)?.trim() || "";
  if (explicit && constantTimeMatch(explicit, expected)) return true;

  const authHeader =
    request.headers.get("authorization") || request.headers.get("Authorization") || "";
  if (authHeader.trim().toLowerCase().startsWith("bearer ")) {
    const bearer = authHeader.trim().slice(7).trim();
    if (constantTimeMatch(bearer, expected)) return true;
  }

  return false;
}

export function getInternalServiceAuthHeaders(): Record<string, string> {
  const token = configuredToken();
  return token ? { [INTERNAL_SERVICE_AUTH_HEADER]: token } : {};
}

export function isInternalServiceRequest(request: Request): boolean {
  const expected = configuredToken();
  const provided = request.headers.get(INTERNAL_SERVICE_AUTH_HEADER)?.trim() || "";
  if (!expected || !provided || expected.length !== provided.length) return false;

  return timingSafeEqual(Buffer.from(provided, "utf8"), Buffer.from(expected, "utf8"));
}

export function isTrustedLoopbackInternalServiceRequest(request?: Request | null): boolean {
  if (!request?.headers) return false;
  return (
    request.headers.get(AUTHZ_HEADER_PEER_LOCALITY) === "loopback" &&
    isInternalServiceRequest(request)
  );
}
