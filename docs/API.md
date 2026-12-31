# API

REST under `/api/v1`, JSON in and out. The complete, always current list with every field is at **http://localhost:4000/api/docs** (Swagger) and `/api/openapi.json` in development. Production does not publish it.

## Sign-in

`POST /auth/login` with `{ "email", "password", "code"? }` sets the HTTP-only cookie `nx_session`. `GET /auth/me` returns the user, the permissions and `csrfToken`. Send that token as the `X-CSRF-Token` header with every request that changes something.

```bash
curl -c jar -H 'Content-Type: application/json' -d '{"email":"manager@demo.nexzware.local","password":"Nexzware@123"}' http://localhost:4000/api/v1/auth/login
TOKEN=$(curl -s -b jar http://localhost:4000/api/v1/auth/me | node -pe 'JSON.parse(require("fs").readFileSync(0)).csrfToken')
curl -b jar -H "X-CSRF-Token: $TOKEN" -H 'Content-Type: application/json' -d '{"name":"Asha","phone":"+91 10000 77777"}' http://localhost:4000/api/v1/leads
```

## Conventions

| Topic | Rule |
|---|---|
| Lists | `?page=1&pageSize=25` return `{ items, total, page, pages }` |
| Times | ISO 8601 with a zone. Stored in UTC, shown in the organization's zone |
| Money | Decimal text such as `"63720"`, never floating point |
| Editing | Send the `version` you read. `409` means someone changed the record first |
| Creating calls and payments | Send an `idempotencyKey`. A repeat returns the first result |
| Errors | `{ "error": { "code", "message", "details" } }`. `details` lists `{ path, message }` for forms |
| Limits | 600 requests a minute per signed-in person, fewer for AI and the public form. `429` carries `Retry-After` |

| Status | Meaning |
|---|---|
| 401 | Not signed in |
| 403 | Signed in, but not allowed (or the CSRF token is missing) |
| 404 | Not found, or belongs to someone you may not see |
| 409 | Conflict: duplicate, outdated version, or the state does not allow it |
| 422 | Invalid input |

## Areas

`/auth`, `/leads`, `/call-desk`, `/calls`, `/follow-ups`, `/calendar`, `/meetings`, `/deals`, `/quotations`, `/customers`, `/invoices`, `/tasks`, `/tickets`, `/campaigns`, `/employees`, `/teams`, `/shifts`, `/attendance`, `/monitoring`, `/quality`, `/messages`, `/notifications`, `/ai`, `/dashboard`, `/reports`, `/search`, `/admin`, `/health`

## Public and provider addresses

| Address | Protection |
|---|---|
| `POST /public/leads` | Site key, 8 per 10 minutes per address, bot trap. See [WEBSITE_INTEGRATION.md](WEBSITE_INTEGRATION.md) |
| `POST /webhooks/telephony/exotel?token=...` | Secret compared in constant time. Each event is stored once, so repeats and late events change nothing |

## Live updates

WebSocket (Socket.IO client, path `/ws`, WebSocket transport) with the same cookie. Events: `notification`, `call.updated`, `presence`, `followup.changed`, `queue.changed`, `monitor.changed`, `pipeline.changed`. They only tell the page to reload data, so permissions are always checked by the REST request.
