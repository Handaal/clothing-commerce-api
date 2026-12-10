import { z } from "zod";

import {
  PublicStorefrontTranslationsSchema,
  TranslationLocaleSchema,
} from "../../../../../src/contracts";
import { parseRequest } from "../../../../../src/http/management-route";
import { publicOptionsResponse, runPublicReadRoute } from "../../../../../src/http/public-route";
import { queryRecord } from "../../../../../src/management/request";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

const QuerySchema = z.object({
  tenantId: z.string().uuid(),
  locale: TranslationLocaleSchema.default("ar"),
});

// PUBLIC (SDK 0.73): the shop's Arabic names/descriptions and hero text, keyed by entity id, for the
// Arabic website. Anything missing shows its original text; unknown or inactive tenants read empty maps.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runPublicReadRoute({
    request,
    responseSchema: PublicStorefrontTranslationsSchema,
    handler: () => {
      const url = new URL(request.url);
      const query = parseRequest(
        QuerySchema,
        queryRecord(url.searchParams, ["tenantId", "locale"]),
      );
      return boundary.merchandisingService.getPublicStorefrontTranslations(
        query.tenantId,
        query.locale,
      );
    },
  });
}

export function OPTIONS(request: Request) {
  return publicOptionsResponse(request);
}
