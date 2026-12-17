import { NextResponse, type NextRequest } from "next/server";

import { corsHeaders } from "./src/http/cors";
import { licenseCheckEnabled, licenseGate, requestLicenseStatus } from "./src/licensing/license";

function refuse(request: NextRequest, status: number, code: string, message: string) {
  const requestId = crypto.randomUUID();
  return NextResponse.json(
    { error: { code, message, requestId } },
    { status, headers: { ...corsHeaders(request), "X-Request-Id": requestId } },
  );
}

/**
 * In front of every API call (one place, so no route can miss it): the licence (ADR-048). A till is held to its
 * own key, phones and the website to the shop's. Without a key only the licence, health and setup calls
 * answer; after the end date it is read-only. A till is never refused for being an older version: updating is
 * always the owner's choice (ADR-048 §4).
 */
export function proxy(request: NextRequest) {
  if (request.method === "OPTIONS") return NextResponse.next();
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
