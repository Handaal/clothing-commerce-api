# Run the platform for a phone on the same Wi-Fi

Use the existing four-repository workspace and ignored environment files. Requirements:
Node >= 24, pnpm 10.33.1, installed dependencies, Docker, and the existing local identity/business
setup. This is development configuration; the production deployment/auth/TLS setup is separate.

## Find the computer address

In PowerShell:

```powershell
Get-NetIPConfiguration -InterfaceAlias 'Wi-Fi'
```

Use its IPv4 address in place of `<PC-IP>` below. DHCP can change it after changing Wi-Fi or
restarting the router. Update every LAN address together. `localhost` on the phone means the
phone itself; `0.0.0.0` is a bind address, not the address to open.

## Environment configuration

Keep existing credentials, tenant/brand settings, and exact permitted POS renderer origins.
Merge LAN origins into the API's comma-separated lists rather than replacing the other clients.

| Repo         | Ignored environment setting                                                            |
| ------------ | -------------------------------------------------------------------------------------- |
| API          | `SUPABASE_URL=http://<PC-IP>:54321` when returning signed storage URLs to the phone    |
| API          | Add `http://<PC-IP>:8081` to `CLERK_AUTHORIZED_PARTIES`                                |
| API          | Add `http://<PC-IP>:8081` and `http://<PC-IP>:3001` to `COMMERCE_CORS_ALLOWED_ORIGINS` |
| Admin Mobile | `EXPO_PUBLIC_COMMERCE_API_URL=http://<PC-IP>:3000`                                     |
| Admin Mobile | `EXPO_PUBLIC_MEDIA_BASE_URL=http://<PC-IP>:3001/media`                                 |
| Admin Mobile | `EXPO_PUBLIC_STOREFRONT_URL=http://<PC-IP>:3001`                                       |
| Storefront   | `COMMERCE_API_URL=http://127.0.0.1:3000` (server-to-server)                            |
| Storefront   | `STOREFRONT_MEDIA_BASE_URL=http://127.0.0.1:3001/media`                                |
| Storefront   | `STOREFRONT_DEV_ORIGINS=<PC-IP>` (hostname/IP only)                                    |
| POS          | `COMMERCE_API_URL=http://localhost:3000` on the computer                               |

The storefront turns loopback `/media/...` URLs into relative browser paths and proxies them to
local storage. Mobile previews use the LAN URL. The API's Supabase URL must be reachable from the
phone when it mints a signed upload URL; changing only the preview base does not fix uploads.
Do not copy server secrets into `EXPO_PUBLIC_*`, `NEXT_PUBLIC_*`, or `VITE_*` variables.

## Database and storage

First check the existing stack. The API needs PostgREST, and media workflows need storage/Kong;
the `supabase:start` package script starts only a minimal database, not the full app stack.

From the API repo:

```powershell
docker ps --filter name=clothing-commerce-api
pnpm exec supabase start --exclude edge-runtime,logflare,vector
```

Run the start command only when the needed local services are stopped/missing. CLI status output
includes credentials; do not commit or paste that output into docs. Use the existing provisioning
workflow for a new database; do not rerun provisioning or reset a working business merely to start it.
See [local Supabase](supabase-local.md) for test isolation and destructive reset commands.

## Start each component in its own terminal

API repository:

```powershell
pnpm dev --hostname 0.0.0.0 --port 3000
```

Storefront repository:

```powershell
pnpm dev --hostname 0.0.0.0 --port 3001
```

Admin Mobile repository:

```powershell
$env:REACT_NATIVE_PACKAGER_HOSTNAME = '<PC-IP>'
$env:BROWSER = 'none'
pnpm dev --lan --port 8081 --web --clear
```

POS repository:

```powershell
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
pnpm dev
```

Clearing `ELECTRON_RUN_AS_NODE` affects that terminal's child processes; it lets Electron start as
an application when a development host has inherited Node mode. POS uses its secure desktop/main
bridge and stays on the computer; its renderer is not a supported phone POS.

## Open and verify

- Expo Go: `exp://<PC-IP>:8081` (the reviewed app uses Expo SDK 58).
- Admin web: `http://<PC-IP>:8081`.
- Storefront: `http://<PC-IP>:3001`.
- API health: `http://<PC-IP>:3000/api/v1/health`.
- Storage health: `http://<PC-IP>:54321/storage/v1/status`.

Check health, a real catalog read, media, and API CORS for the admin origin. A health response
alone does not prove database authorization, checkout, or uploads. Use a real authorized Clerk
development login on mobile and existing POS PIN accounts on desktop.

## Troubleshooting

- If the phone cannot connect, verify the current Wi-Fi IPv4, both devices' network, the process
  listeners, Node/Docker firewall allowance for that network, and router client isolation.
- If HTML loads but storefront buttons do not work, check `STOREFRONT_DEV_ORIGINS` and restart Next.
- If images work but uploads fail, inspect the signed upload host and the API `SUPABASE_URL`.
- If Metro reports a stale cache/unknown module, stop only this app's Metro process and restart with
  `--clear`. Do not reset the database or reinstall unrelated dependencies for a bundler cache.
- If Electron reports an undefined `app`, clear `ELECTRON_RUN_AS_NODE` in its launch environment.
- A port collision needs inspection of the owning process; do not stop another project blindly.

Do not use wildcard CORS/Clerk origins, disable Electron web security, or expose database
credentials to make LAN access work. Production needs its own reachable HTTPS origins and release
configuration; personal development IPs never belong in committed environment files.
