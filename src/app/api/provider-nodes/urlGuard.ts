import { NextResponse } from "next/server";
import {
  OutboundUrlGuardError,
  parseAndValidateNonMetadataUrl,
  parseAndValidatePublicUrl,
  parseOutboundUrl,
} from "@/shared/network/outboundUrlGuard";
import { arePrivateProviderUrlsAllowed } from "@/shared/network/outboundUrlGuardPolicy";

const TRUE_VALUES = new Set(["1", "true", "yes", "on"]);

function isExplicitLocalOverrideEnabled(): boolean {
  const localRaw = (process.env.OMNIROUTE_ALLOW_LOCAL_PROVIDER_URLS || "").trim().toLowerCase();
  if (TRUE_VALUES.has(localRaw)) return true;
  const privRaw = (process.env.OMNIROUTE_ALLOW_PRIVATE_PROVIDER_URLS || "").trim().toLowerCase();
  return TRUE_VALUES.has(privRaw);
}

function guardProviderNodeBaseUrl(baseUrl: string): void {
  if (arePrivateProviderUrlsAllowed()) {
    // Even if private URLs are allowed, still block cloud metadata endpoints
    parseAndValidateNonMetadataUrl(baseUrl);
    return;
  }
  if (isExplicitLocalOverrideEnabled()) {
    parseAndValidateNonMetadataUrl(baseUrl);
    return;
  }
  const parsed = parseOutboundUrl(baseUrl);
  if (parsed.protocol !== "https:") {
    throw new OutboundUrlGuardError(
      "Provider base URL must use HTTPS (enable OMNIROUTE_ALLOW_LOCAL_PROVIDER_URLS=true for local testing)",
      {
        code: "OUTBOUND_URL_GUARD_BLOCKED",
        url: baseUrl,
        hostname: parsed.hostname,
      }
    );
  }
  parseAndValidatePublicUrl(baseUrl);
}

export function validateProviderNodeBaseUrl(baseUrl: string): NextResponse | null {
  try {
    guardProviderNodeBaseUrl(baseUrl);
    return null;
  } catch (error) {
    const message =
      error instanceof OutboundUrlGuardError
        ? error.code === "OUTBOUND_URL_INVALID"
          ? "Invalid provider base URL format"
          : error.message
        : "Invalid provider base URL";
    return NextResponse.json(
      {
        error: {
          message: "Invalid request",
          details: [{ field: "baseUrl", message }],
        },
      },
      { status: 400 }
    );
  }
}
