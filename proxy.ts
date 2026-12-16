import { NextResponse, type NextRequest } from "next/server";

import { clientUpgradeRequired } from "./src/http/client-version";
import { corsHeaders } from "./src/http/cors";
import { licenseCheckEnabled, licenseGate, requestLicenseStatus } from "./src/licensing/license";

function refuse(
  request: NextRequest,
  status: number,
  code: string,
  message: string,
  details?: object,
) {
  const requestId = crypto.randomUUID();
  return NextResponse.json(
    { error: { code, message, requestId, ...(details ? { details } : {}) } },
    { status, headers: { ...corsHeaders(request), "X-Request-Id": requestId } },
  );
}

/**
 * In front of every API call (one place, so no route can miss it):
 * 1. a till older than the server supports is told to update (426);
 * 2. the licence (ADR-048): a till is held to its own key, phones and the website to the shop's. Without a
 *    key only the licence, health and setup calls answer; after the end date it is read-only.
 */
export function proxy(request: NextRequest) {
  if (request.method === "OPTIONS") return NextResponse.next();
  const upgrade = clientUpgradeRequired(request.headers, request.nextUrl.pathname);
  if (upgrade) {
    return refuse(request, 426, upgrade.code, upgrade.message, { minimumVersion: upgrade.minimum });
  }
  if (!licenseCheckEnabled()) return NextResponse.next();
  const refusal = licenseGate(
    request.method,
    request.nextUrl.pathname,
    requestLicenseStatus(request.headers),
  );
  return refusal
    ? refuse(request, refusal.httpStatus, refusal.code, refusal.message)
    : NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
