# Integration Architecture

All clients configure an API base URL and instantiate `@shifted/clothing-commerce-sdk`. The SDK
uses standard `fetch`, validates successful responses against the Zod-derived contract, and exposes
typed network, HTTP, and contract errors. It can send `X-Client-Type` and `X-Client-Version`.

Allowed client types are `pos-desktop`, `storefront`, and `admin-mobile`. Metadata is diagnostic and
will later support compatibility policy; it is not authentication or device management. Custom
headers are covered by API CORS preflight support.

No client receives server secrets or directly uses privileged Supabase access. Authorization
and tenant isolation are enforced by the API regardless of UI state.
Admin Mobile supplies Clerk tokens; POS uses main-owned POS-native access tokens; Storefront
uses the public guest contract. See [current state](current-v1-state.md) and
[SDK consumption](../sdk/consumption.md) for the current pins and protected client transport.
