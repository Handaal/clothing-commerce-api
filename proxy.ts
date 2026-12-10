import { NextResponse, type NextRequest } from "next/server";

import { corsHeaders } from "./src/http/cors";
import { licenseCheckEnabled, licenseGate, licenseStatus } from "./src/licensing/license";

/**
 * The licence check in front of every API call (one place, so no route can miss it). Without an activation
 * key only the licence, health and setup-status calls answer; after the end date the shop is read-only.
 */
export function proxy(request: NextRequest) {
  if (!licenseCheckEnabled()) return NextResponse.next();
  const refusal = licenseGate(request.method, request.nextUrl.pathname, licenseStatus());
  if (!refusal) return NextResponse.next();
  const requestId = crypto.randomUUID();
  return NextResponse.json(
    { error: { code: refusal.code, message: refusal.message, requestId } },
    {
      status: refusal.httpStatus,
      headers: { ...corsHeaders(request), "X-Request-Id": requestId },
    },
  );
}

export const config = { matcher: "/api/:path*" };
