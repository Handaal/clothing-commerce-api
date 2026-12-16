import { ShopOperationError } from "../shop-operations/errors";
import { z } from "zod";

import type { AuthorizationContext } from "../authorization";
import { AuthorizationError } from "../authorization/errors";
import type { AuthorizationContextResolver } from "../authorization/context-resolver";
import { CatalogError } from "../catalog/catalog-errors";
import type { ApiError, ApiErrorDetail } from "../contracts";
import { FulfillmentError } from "../fulfillments/errors";
import { InventoryError } from "../inventory/errors";
import { InvalidCursorError } from "../management/cursor";
import { ManagementNotFoundError } from "../management/errors";
import { OrderError } from "../orders/errors";
import { PosSaleError } from "../pos/errors";
import { CashShiftError } from "../cash-shifts/errors";
import { PosApprovalError } from "../pos/approvals";
import { BackupError } from "../backups/service";
import { OfflinePosError } from "../pos/offline-errors";
import { PosAuthError } from "../pos/pos-auth-errors";
import { SupplierError } from "../suppliers/errors";
import { CustomerArError } from "../customers/customers-ar-errors";
import { StaffError } from "../staff/errors";
import { AttendanceError } from "../attendance/errors";
import { ReturnError } from "../returns/errors";
import { AfterPurchaseError } from "../orders/after-purchase";
import { PromotionError } from "../promotions/errors";
import { MerchandisingError } from "../merchandising/errors";
import { ReportingError } from "../reporting/errors";
import { SettingsError } from "../settings/errors";
import { AccountError } from "../accounts/errors";
import { BusinessSetupError } from "../onboarding/errors";
import { LicenseError } from "../licensing/license";
import { corsHeaders } from "./cors";

/**
 * The single centralized management API boundary. Every management route runs through one of the two
 * runners below, which own request-id generation, tenant-header parsing, authorization-context
 * resolution, input/response validation, uniform error mapping, and the response headers (X-Request-Id,
 * Cache-Control: no-store, CORS). Route handlers contain no try/catch and no header wiring.
 */

/** A validation failure of the inbound request (query, path, or tenant header). Maps to 400. */
export class RequestValidationError extends Error {
  constructor(readonly issues: readonly ApiErrorDetail[]) {
    super("The request is not valid.");
    this.name = "RequestValidationError";
  }
}

/** A server-side violation of the external response contract. Maps to a safe 500 (never leaked). */
class ResponseContractError extends Error {
  constructor() {
    super("The response failed external contract validation.");
    this.name = "ResponseContractError";
  }
}

const TenantHeaderSchema = z.string().uuid();

// The platform idempotency mechanism for the write boundary: a required Idempotency-Key header. It is
// carried out-of-band (never in the body) so it stays out of the payload the ledger fingerprints, and is
// bounded so a key cannot become an unbounded storage/index burden. The domain normalizes it further
// (lower/btrim); same key + different body is rejected by the database as a 409 IDEMPOTENCY_CONFLICT.
const IdempotencyKeyHeaderSchema = z.string().trim().min(1).max(200);

/** Parses and validates a request payload (query/path), raising a 400-mapped error with safe details. */
/** Where a text holds the NUL character, which PostgreSQL text cannot store; null when nowhere. */
function findNullCharacter(
  value: unknown,
  path: readonly (string | number)[] = [],
): readonly (string | number)[] | null {
  if (typeof value === "string") return value.includes("\u0000") ? path : null;
  if (typeof value !== "object" || value === null) return null;
  const entries: Iterable<[string | number, unknown]> = Array.isArray(value)
    ? value.entries()
    : Object.entries(value);
  for (const [key, item] of entries) {
    if (typeof key === "string" && key.includes("\u0000")) return path;
    const found = findNullCharacter(item, [...path, key]);
    if (found) return found;
  }
  return null;
}

export function parseRequest<T>(schema: z.ZodType<T>, data: unknown): T {
  const nullCharacter = findNullCharacter(data);
  if (nullCharacter) {
    throw new RequestValidationError([
      {
        path: [...nullCharacter],
        message: "The text contains a character that cannot be saved. Type it again.",
      },
    ]);
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new RequestValidationError(
      result.error.issues.map((issue) => ({
        path: issue.path.map((segment) =>
          typeof segment === "number" ? segment : String(segment),
        ),
        message: issue.message,
      })),
    );
  }
  return result.data;
}

function requireTenantId(request: Request): string {
  const header = request.headers.get("X-Tenant-Id");
  if (header === null || header.trim() === "") {
    throw new RequestValidationError([
      { path: ["X-Tenant-Id"], message: "The X-Tenant-Id header is required." },
    ]);
  }
  const parsed = TenantHeaderSchema.safeParse(header);
  if (!parsed.success) {
    throw new RequestValidationError([
      { path: ["X-Tenant-Id"], message: "The X-Tenant-Id header must be a UUID." },
    ]);
  }
  return parsed.data;
}

export function requireIdempotencyKey(request: Request): string {
  const header = request.headers.get("Idempotency-Key");
  if (header === null || header.trim() === "") {
    throw new RequestValidationError([
      { path: ["Idempotency-Key"], message: "The Idempotency-Key header is required." },
    ]);
  }
  const parsed = IdempotencyKeyHeaderSchema.safeParse(header);
  if (!parsed.success) {
    throw new RequestValidationError([
      {
        path: ["Idempotency-Key"],
        message: "The Idempotency-Key header must be 1 to 200 characters.",
      },
    ]);
  }
  return parsed.data;
}

/** A request body larger than the route's transport ceiling. Maps to 413; the body is never parsed. */
export class PayloadTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super("The request body is too large.");
    this.name = "PayloadTooLargeError";
  }
}

/**
 * ADR-043 §6: the transport ceiling for requests that carry a POS credential (sign-in, provisioning, PIN
 * reset, step-up). This is an INFRASTRUCTURE bound on the whole HTTP body so an oversized request cannot
 * become a parsing/hashing resource sink — it is NOT a product PIN-length rule (PINs have no product
 * maximum; anything that fits this request is accepted).
 */
export const POS_CREDENTIAL_MAX_BODY_BYTES = 16 * 1024;

async function readBoundedText(request: Request, maxBytes: number): Promise<string> {
  const declared = request.headers.get("Content-Length");
  if (declared !== null && /^[0-9]+$/.test(declared.trim()) && Number(declared) > maxBytes) {
    throw new PayloadTooLargeError(maxBytes);
  }
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new PayloadTooLargeError(maxBytes);
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
}

/**
 * Reads and validates a JSON request body. A missing/malformed body or a schema failure maps to 400. When
 * `maxBodyBytes` is given the body is streamed with that ceiling and an oversized body maps to 413 without
 * ever being buffered past the limit or parsed.
 */
export async function parseJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBodyBytes?: number,
): Promise<T> {
  let raw: unknown;
  try {
    raw =
      maxBodyBytes === undefined
        ? await request.json()
        : JSON.parse(await readBoundedText(request, maxBodyBytes));
  } catch (error) {
    if (error instanceof PayloadTooLargeError) throw error;
    throw new RequestValidationError([
      { path: ["body"], message: "The request body must be valid JSON." },
    ]);
  }
  return parseRequest(schema, raw);
}

function jsonResponse(
  status: number,
  body: unknown,
  requestId: string,
  request?: Request,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(request),
      "Content-Type": "application/json",
      "X-Request-Id": requestId,
    },
  });
}

function errorBody(
  code: string,
  message: string,
  requestId: string,
  details?: readonly ApiErrorDetail[],
): ApiError {
  return {
    error: {
      code,
      message,
      requestId,
      ...(details !== undefined ? { details: [...details] } : {}),
    },
  };
}

function mapError(error: unknown, requestId: string, request?: Request): Response {
  if (error instanceof RequestValidationError) {
    return jsonResponse(
      400,
      errorBody("VALIDATION_ERROR", "The request is not valid.", requestId, error.issues),
      requestId,
      request,
    );
  }
  if (error instanceof PayloadTooLargeError) {
    return jsonResponse(
      413,
      errorBody("PAYLOAD_TOO_LARGE", error.message, requestId),
      requestId,
      request,
    );
  }
  if (error instanceof InvalidCursorError) {
    return jsonResponse(
      400,
      errorBody("INVALID_CURSOR", error.message, requestId),
      requestId,
      request,
    );
  }
  if (error instanceof AuthorizationError) {
    return jsonResponse(
      error.httpStatus,
      errorBody(error.code, error.message, requestId),
      requestId,
      request,
    );
  }
  if (error instanceof ManagementNotFoundError) {
    return jsonResponse(404, errorBody(error.code, error.message, requestId), requestId, request);
  }
  if (
    error instanceof OrderError ||
    error instanceof FulfillmentError ||
    error instanceof InventoryError ||
    error instanceof PosSaleError ||
    error instanceof OfflinePosError ||
    error instanceof PosAuthError ||
    error instanceof CatalogError ||
    error instanceof ReturnError ||
    error instanceof AfterPurchaseError ||
    error instanceof SupplierError ||
    error instanceof CustomerArError ||
    error instanceof StaffError ||
    error instanceof AttendanceError ||
    error instanceof CashShiftError ||
    error instanceof PosApprovalError ||
    error instanceof ShopOperationError ||
    error instanceof BackupError ||
    error instanceof PromotionError ||
    error instanceof MerchandisingError ||
    error instanceof ReportingError ||
    error instanceof SettingsError ||
    error instanceof BusinessSetupError ||
    error instanceof LicenseError ||
    error instanceof AccountError
  ) {
    const details =
      error instanceof PosSaleError &&
      error.code === "PRICE_CHANGED" &&
      error.authoritativeTotalMinor !== undefined
        ? [
            {
              path: ["expectedTotalMinor"],
              message: "Refresh and reconfirm the authoritative total.",
              value: error.authoritativeTotalMinor,
            },
          ]
        : error instanceof InventoryError && error.conflicts !== undefined
          ? error.conflicts.flatMap((conflict) =>
              (
                [
                  "balanceVersion",
                  "allocationVersion",
                  "websiteOnHand",
                  "posOnHand",
                  "unallocatedOnHand",
                  "posReserved",
                ] as const
              ).map((field) => ({
                path: ["lines", conflict.variantId, field],
                message: "Current value; reload the split and retry.",
                value: conflict[field],
              })),
            )
          : undefined;
    return jsonResponse(
      error.httpStatus,
      errorBody(error.code, error.message, requestId, details),
      requestId,
      request,
    );
  }
  // Unknown/internal (including ResponseContractError and any repository defect). Never leak details to the
  // client, but ALWAYS log the underlying cause server-side, keyed by the same requestId the response carries,
  // so an otherwise-opaque 500 (e.g. a missing DB grant surfacing as SQLSTATE 42501) is diagnosable from the
  // logs instead of silently swallowed. The request body is deliberately NOT logged — it may carry secrets
  // (PINs, tokens); the method + path is enough to locate the route.
  console.error(
    `[management-route] Unhandled error requestId=${requestId}` +
      (request ? ` ${request.method} ${new URL(request.url).pathname}` : ""),
    error,
  );
  return jsonResponse(
    500,
    errorBody("INTERNAL_ERROR", "An unexpected error occurred.", requestId),
    requestId,
    request,
  );
}

function validateResponse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ResponseContractError();
  }
  return result.data;
}

/** OPTIONS preflight response shared by every management route. */
export function managementOptionsResponse(request?: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/**
 * Runs a tenant-scoped management route: requires and validates X-Tenant-Id, resolves the full
 * AuthorizationContext, invokes the handler, validates the response against its external contract, and
 * attaches the standard headers. All thrown errors are mapped to the frozen envelope.
 */
export async function runTenantManagementRoute<T>(options: {
  readonly request: Request;
  readonly contextResolver: AuthorizationContextResolver;
  readonly responseSchema: z.ZodType<T>;
  readonly handler: (context: AuthorizationContext, requestId: string) => Promise<T>;
}): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const requestedTenantId = requireTenantId(options.request);
    const context = await options.contextResolver.resolve({
      request: options.request,
      requestedTenantId,
    });
    const value = await options.handler(context, requestId);
    return jsonResponse(
      200,
      validateResponse(options.responseSchema, value),
      requestId,
      options.request,
    );
  } catch (error) {
    return mapError(error, requestId, options.request);
  }
}

/** Builds a downloadable document response (e.g. CSV) with the standard headers plus Content-Disposition. */
function documentResponse(
  document: { readonly body: string; readonly filename: string; readonly mediaType: string },
  requestId: string,
  request?: Request,
): Response {
  return new Response(document.body, {
    status: 200,
    headers: {
      ...corsHeaders(request),
      // Let browser clients read the filename cross-origin (native clients read it unconditionally).
      "Access-Control-Expose-Headers": "X-Request-Id, Content-Disposition",
      "Content-Type": `${document.mediaType}; charset=utf-8`,
      "Content-Disposition": `attachment; filename="${document.filename}"`,
      "X-Request-Id": requestId,
    },
  });
}

/**
 * Runs a tenant-scoped management route that streams a generated DOCUMENT (e.g. a CSV export) rather than
 * a JSON DTO: it requires and validates X-Tenant-Id, resolves the full AuthorizationContext, invokes the
 * handler, and returns the document with the correct Content-Type/Content-Disposition. Errors map to the
 * SAME frozen JSON envelope as every other route, so a failed export is a normal typed API error.
 */
export async function runTenantManagementDocumentRoute(options: {
  readonly request: Request;
  readonly contextResolver: AuthorizationContextResolver;
  readonly handler: (
    context: AuthorizationContext,
    requestId: string,
  ) => Promise<{ readonly body: string; readonly filename: string; readonly mediaType: string }>;
}): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const requestedTenantId = requireTenantId(options.request);
    const context = await options.contextResolver.resolve({
      request: options.request,
      requestedTenantId,
    });
    const document = await options.handler(context, requestId);
    return documentResponse(document, requestId, options.request);
  } catch (error) {
    return mapError(error, requestId, options.request);
  }
}

/**
 * Runs a tenant-scoped management route that streams a FILE (bytes, e.g. a backup) rather than JSON or
 * text. Errors map to the same JSON envelope as every other route.
 */
export async function runTenantManagementFileRoute(options: {
  readonly request: Request;
  readonly contextResolver: AuthorizationContextResolver;
  readonly handler: (
    context: AuthorizationContext,
    requestId: string,
  ) => Promise<{
    readonly body: ReadableStream<Uint8Array>;
    readonly sizeBytes: number;
    readonly fileName: string;
  }>;
}): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const requestedTenantId = requireTenantId(options.request);
    const context = await options.contextResolver.resolve({
      request: options.request,
      requestedTenantId,
    });
    const file = await options.handler(context, requestId);
    return new Response(file.body, {
      status: 200,
      headers: {
        ...corsHeaders(options.request),
        "Access-Control-Expose-Headers": "X-Request-Id, Content-Disposition",
        "Content-Type": "application/octet-stream",
        "Content-Length": String(file.sizeBytes),
        "Content-Disposition": `attachment; filename="${file.fileName}"`,
        "Cache-Control": "no-store",
        "X-Request-Id": requestId,
      },
    });
  } catch (error) {
    return mapError(error, requestId, options.request);
  }
}

/**
 * Runs a tenant-scoped management WRITE route: requires and validates X-Tenant-Id and the
 * Idempotency-Key header, resolves the full AuthorizationContext, parses and validates the JSON body,
 * invokes the handler (which delegates to the existing domain service — authorization, scope, lifecycle,
 * and ledger rules all live there), validates the response contract, and attaches the standard headers.
 * The tenant, actor membership, and idempotency key are supplied to the handler; route handlers contain
 * no try/catch, no authorization logic, and no inventory SQL.
 */
export async function runTenantManagementWriteRoute<TBody, TResult>(options: {
  readonly request: Request;
  readonly contextResolver: AuthorizationContextResolver;
  readonly requestSchema: z.ZodType<TBody>;
  readonly responseSchema: z.ZodType<TResult>;
  /** Optional transport ceiling for the JSON body (413 above it). */
  readonly maxBodyBytes?: number;
  readonly handler: (input: {
    readonly context: AuthorizationContext;
    readonly body: TBody;
    readonly idempotencyKey: string;
    readonly requestId: string;
  }) => Promise<TResult>;
}): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const requestedTenantId = requireTenantId(options.request);
    const idempotencyKey = requireIdempotencyKey(options.request);
    const context = await options.contextResolver.resolve({
      request: options.request,
      requestedTenantId,
    });
    const body = await parseJsonBody(options.request, options.requestSchema, options.maxBodyBytes);
    const value = await options.handler({ context, body, idempotencyKey, requestId });
    return jsonResponse(
      200,
      validateResponse(options.responseSchema, value),
      requestId,
      options.request,
    );
  } catch (error) {
    return mapError(error, requestId, options.request);
  }
}

/**
 * Runs a tenant-scoped management route that parses a JSON body but is NOT an idempotent mutation (for
 * example minting an upload intent): it requires and validates X-Tenant-Id, resolves the full
 * AuthorizationContext, parses/validates the body, and validates the response. No Idempotency-Key is
 * required because the operation performs no durable state change of its own.
 */
export async function runTenantManagementBodyRoute<TBody, TResult>(options: {
  readonly request: Request;
  readonly contextResolver: AuthorizationContextResolver;
  readonly requestSchema: z.ZodType<TBody>;
  readonly responseSchema: z.ZodType<TResult>;
  /** Optional transport ceiling for the JSON body (413 above it). */
  readonly maxBodyBytes?: number;
  readonly handler: (input: {
    readonly context: AuthorizationContext;
    readonly body: TBody;
    readonly requestId: string;
  }) => Promise<TResult>;
}): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const requestedTenantId = requireTenantId(options.request);
    const context = await options.contextResolver.resolve({
      request: options.request,
      requestedTenantId,
    });
    const body = await parseJsonBody(options.request, options.requestSchema, options.maxBodyBytes);
    const value = await options.handler({ context, body, requestId });
    return jsonResponse(
      200,
      validateResponse(options.responseSchema, value),
      requestId,
      options.request,
    );
  } catch (error) {
    return mapError(error, requestId, options.request);
  }
}

/** Device-authorized write boundary. It validates tenant, permanent sync key, body, and response,
 * but deliberately does not require a live human browser session. */
export async function runTenantDeviceWriteRoute<TBody, TResult>(options: {
  readonly request: Request;
  readonly requestSchema: z.ZodType<TBody>;
  readonly responseSchema: z.ZodType<TResult>;
  readonly handler: (input: {
    readonly tenantId: string;
    readonly body: TBody;
    readonly idempotencyKey: string;
  }) => Promise<TResult>;
}): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const tenantId = requireTenantId(options.request);
    const idempotencyKey = requireIdempotencyKey(options.request);
    const body = await parseJsonBody(options.request, options.requestSchema);
    const value = await options.handler({ tenantId, body, idempotencyKey });
    return jsonResponse(
      200,
      validateResponse(options.responseSchema, value),
      requestId,
      options.request,
    );
  } catch (error) {
    return mapError(error, requestId, options.request);
  }
}

/**
 * Runs a PUBLIC JSON body route: no tenant header, no authorization context, no idempotency key. It parses
 * and validates the body, invokes the handler, validates the response contract, and maps thrown errors to
 * the frozen envelope. This is the boundary for the pos_pin login endpoint, which is pre-tenant and pre-auth
 * by nature — the credential itself (username + PIN) is what authenticates, verified inside the handler.
 */
export async function runPublicBodyRoute<TBody, TResult>(options: {
  readonly request: Request;
  readonly requestSchema: z.ZodType<TBody>;
  readonly responseSchema: z.ZodType<TResult>;
  /** Transport ceiling for the JSON body (413 above it). Public routes always carry one. */
  readonly maxBodyBytes: number;
  readonly handler: (input: {
    readonly body: TBody;
    readonly requestId: string;
  }) => Promise<TResult>;
}): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const body = await parseJsonBody(options.request, options.requestSchema, options.maxBodyBytes);
    const value = await options.handler({ body, requestId });
    return jsonResponse(
      200,
      validateResponse(options.responseSchema, value),
      requestId,
      options.request,
    );
  } catch (error) {
    return mapError(error, requestId, options.request);
  }
}

/**
 * Runs an identity-only management route (the /me/tenants bootstrap): authenticates the identity WITHOUT
 * any tenant context and never reads X-Tenant-Id.
 */
export async function runIdentityManagementRoute<T>(options: {
  readonly request?: Request;
  readonly responseSchema: z.ZodType<T>;
  readonly handler: (requestId: string) => Promise<T>;
}): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const value = await options.handler(requestId);
    return jsonResponse(
      200,
      validateResponse(options.responseSchema, value),
      requestId,
      options.request,
    );
  } catch (error) {
    return mapError(error, requestId, options.request);
  }
}
