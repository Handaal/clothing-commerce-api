# System context

The platform has one commerce core and three independently versioned clients:

```text
POS desktop -----------\
Storefront ------------- HTTP(S) / versioned SDK --> Commerce API --> Supabase PostgreSQL / Storage
Admin Mobile ----------/
```

POS and online are sales channels; mobile is a management channel. They share one product/variant,
physical-location inventory, canonical order and customer domain. Orders may mix brands; each line
retains its brand and the order retains a home brand. The API owns business rules and authorization.

Admin Mobile uses Clerk; POS uses POS-native username/PIN tokens with protected main-process
storage; Storefront uses public guest reads/checkout and number/phone tracking. The API verifies
identities and re-resolves authorization on each protected request. UI visibility and the service-role
database transport never authorize an operation.

Electron SQLite is durable local operational state for one till, not another business database.
The current offline model is online-first with bounded emergency cash sales and exact signed replay;
the earlier stock-partition/per-till-grant model is superseded by ADR-042 section 13.

See [current state](current-v1-state.md), [recent work](recent-work.md),
[repository boundaries](repository-boundaries.md), and [LAN startup](../development/lan-development.md).
