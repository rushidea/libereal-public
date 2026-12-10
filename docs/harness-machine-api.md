# Harness machine API

The website owns business records and validates every operation. An external worker calls over HTTPS using `x-libereal-harness-token`, `x-libereal-harness-client-id`, and `x-libereal-harness-env`. Grant each client only the scopes and objects it needs. The API uses its own machine credentials and scopes. Existing website staff approvals, MFA, and evidence remain authoritative.

## Route and scope matrix

All paths below are relative to `/api/internal/harness`.

| Method | Path | Scope | Effect |
| --- | --- | --- | --- |
| GET | `/events` | `events.read` | List pilot approval and feedback events |
| GET | `/inquiries/[id]/context` | `inquiry.read` | Read inquiry context; default Worker path also settles expired quotes |
| GET | `/inquiries/[id]/context/read-only` | `inquiry.read` | Read context and derive expiry status without business writes |
| GET | `/inquiries/[id]/feedback` | `inquiry.read` | Read feedback |
| GET | `/inquiries/[id]/status` | `inquiry.read` | Read inquiry and reconciliation status |
| GET | `/inquiries/[id]/supplier-evidence` | `inquiry.read` | Read supplier evidence |
| POST | `/inquiries/[id]/quote-preview` | `inquiry.quote.preview` | Preview the quote |
| POST | `/inquiries/[id]/supplier-review` | `inquiry.supplier_review.prepare` | Prepare a review task with version and idempotency checks |
| POST | `/inquiries/[id]/lease/claim` | `inquiry.lease` | Claim a fenced lease |
| POST | `/inquiries/[id]/lease/release` | `inquiry.lease` | Complete or cancel the current lease |
| GET | `/inquiries/[id]/pricing-context` | `pricing.read` | Read scoped pricing facts |
| POST | `/inquiries/[id]/pricing-impact-preview` | `pricing.impact.preview` | Preview price impact |
| GET | `/orders/[id]/context` | `order.read` | Read approval and credit facts |
| POST | `/orders/[id]/merchant-approval-preview` | `order.approval.preview` | Preview merchant acceptance constraints |
| GET | `/orders/[id]/purchase-workspace` | `purchase.read` | Read purchase facts |
| POST | `/orders/[id]/purchase-preparation-preview` | `purchase.prepare.preview` | Preview purchase requirements |
| POST | `/orders/[id]/supplier-payment-preview` | `purchase.payment.preview` | Preview supplier payment constraints |
| POST | `/orders/[id]/supply-change-preview` | `purchase.supply_change.preview` | Preview supply change scope |
| GET | `/orders/[id]/fulfillment-context` | `fulfillment.read` | Read parcels, batches, and receipts |
| POST | `/orders/[id]/fulfillment-event-preview` | `fulfillment.event.preview` | Preview dispatch and physical receipt scope |
| GET | `/orders/[id]/finance-context` | `finance.read` | Read balances, allocations, and invoice plans |
| POST | `/orders/[id]/finance-action-preview` | `finance.action.preview` | Preview allocation, invoicing, or supplier reconciliation |
| GET | `/after-sale-cases/[id]/context` | `after_sale.read` | Read an after-sale case and its original evidence |
| POST | `/after-sale-cases/[id]/action-preview` | `after_sale.action.preview` | Preview return, exchange, resend, or refund constraints |

Standard inquiry and event routes use the configured `pilotInquiryIds` when present. Pricing requires the client's `pilotPricingInquiryIds` and honors the global inquiry restriction. Order routes require the client's `pilotOrderIds`. Case routes require the client's `pilotAfterSaleCaseIds`. A parent grant does not authorize a child belonging to another object.

Pricing, order, purchase, fulfillment, finance, and after-sale previews are read-only. For these routes, use the `objectVersion` returned for the relevant parent or selected purchase and pass it as `expectedVersion`. The idempotency key is the SHA-256 of the UTF-8 JSON array `[tool, objectId, bodyWithoutIdempotencyKey]` with recursively sorted object keys and array order preserved. A successful preview echoes that key as `requestKey`. The same key binds intent. Checks on current shared state, such as waybill ownership, still run on every request. A preview can return business blockers in a 200 response. It does not record a dispatch, payment, invoice, refund, or approval.

## Supervisor inquiry reads

Bind the supervisor's context tool to `GET /inquiries/[id]/context/read-only`.
This route shares the existing machine authentication and inquiry allowlist,
accepts no query parameters, and fixes the service mode to `read_only`.
Missing route support means unavailable; never fall back to the default context
route. Older deployments ignore unknown context query parameters and may write
before the client can inspect the response, which is why the supervisor needs
the distinct path.

The response keeps the existing envelope and adds `data.mode: "read_only"` and
`data.observedAt` (ISO time). `data.inquiry.status`, quote `status`,
`inquiryVersion` and quote `contentHash` retain stored-record meaning.
`data.inquiry.effectiveStatus` and each quote's `effectiveStatus` separately
describe expiry at the same observation time. This is a read-time projection,
not a transactional snapshot of concurrent business changes.

On a supporting deployment, the existing context route also accepts exactly
one `mode=read_only` value. Empty, unknown or duplicate modes return HTTP 400
with `INVALID_CONTEXT_MODE`, after authorization and before querying records.
With no mode, that route preserves legacy Worker settlement and notifications.
The query option is not the supervisor's compatibility boundary. Human account
permission binding and the fixed server-side tool remain Mac integration work.

## Monitor v2 on staging

Use the two dedicated machine scopes with independent clients, tokens and
configuration. Each client has the `staging` environment, a future `expiresAt`,
a fixed `supervisorActorId` and a nonempty `allowedRegions` list of `cn` or
`intl`. These values constrain the client’s operating region. Reads use the
same staging website and its data across both regions. Give each client
exactly one scope. These clients cannot claim a lease,
prepare an inquiry review, subscribe to events or use another client’s scope.
Machine requests use the three Harness headers and reject browser cookies,
authorization headers and caller-supplied authority.

Use the public staging HTTPS origin for website and machine requests. A
reverse proxy preserves `Host: staging.libereal.cn` when forwarding to the
internal Next.js listener. The staging Host check covers workspace v1 and v2
confirmation and key GETs as well as the business grant and v2 machine routes.
The website confirmation POST requires `Origin: https://staging.libereal.cn`.
The proxy must preserve the ordinary Host header for these staging routes.

The website pairing pages require an authenticated administrator. Open the
GET confirmation page first, then submit its form from the same active website
session with the same client, region, challenge and return origin. The challenge
is 43 base64url characters. The form uses
`application/x-www-form-urlencoded`. For v2, the default Monitor return origin
is `https://localhost:4321/`, and `https://127.0.0.1:4321/` is also accepted.
Pairing delivers the signed token in the URL fragment. The legacy inquiry
pairing at `/api/admin/harness/supervisor-grant` defaults to the IP origin and
also accepts the localhost origin explicitly. For well-formed pairing requests,
missing or inactive website sessions return `401` before the server evaluates
the selected client or its allowlists. Workspace and business public-key
requests on staging can be made without a website session.

| Method | Full path | Result |
| --- | --- | --- |
| GET, POST | `/api/admin/harness/workspace-snapshot` | Confirm and issue a `w2` workspace snapshot |
| POST | `/api/internal/harness/monitor/workspace/authorize-read` | Authorize a one-time aggregate read with `w2` and `supervisor.workspace.verify` |
| POST | `/api/internal/harness/monitor/workspace/verify-session` | Verify current website session and aggregate permissions with `w2` and `supervisor.workspace.verify` |
| GET, POST | `/api/admin/harness/business-grant` | Confirm and issue a `b2` grant for one domain and object |
| GET | `/api/internal/harness/monitor/business/[domain]/[id]/context` | Return the projected object with `supervisor.business.read` and `b2api` |
| POST | `/api/internal/harness/monitor/business/[domain]/[id]/authorize-summarize` | Revalidate authority to summarize the projection with the same scope and proof |

### Workspace snapshots

Send `version=2`, `clientId`, `region`, `challenge` and an optional
`returnOrigin` on the GET and POST. Fetch `?format=key` for the legacy
`key` and v2 `keyV2` Ed25519 public keys, encoded as DER SPKI in base64url.
Leaving out `version` keeps the legacy `w1` display flow and the IP loopback
default. The v2 token uses the `w2` prefix, a gzip-compressed JSON payload and
the key context `libereal/staging/workspace-snapshot/v2`. Verify the signature
over `w2.<payload>` and check issuer, audience, purpose
`workspace_assistant_read`, challenge and expiry. The encoded token limit is
64 KiB and the decompressed JSON limit is 512 KiB. A snapshot lasts at most five
minutes and ends sooner when the website session or machine credential expires.

The signed claims bind the workspace, actor, client, region, current permission
version and opaque website session reference. Resources include collection time,
Shanghai time zone and a fixed data window. Recent orders are display-only,
limited to 12 rows and accompanied by total, page size and truncation status.
Analytics, finance and promotions are eligible for assistant use when the website
permissions permit them. Finance includes up to 100 rows and sets `truncated`
when the source reaches that limit. The promotion window includes active offers
where `startsAt <= collectedAt < endsAt`.

Send JSON `{ "snapshotToken": "<w2>" }` to `authorize-read`. Optional `region`
must match the token. Optional `resources` requests a nonempty, unique subset
of the allowed aggregate resources. When the client has an `allowedProviderIds`
list, `providerId` is required and must match an entry. Without a list, the
server accepts either an omitted `providerId` or a valid ID. An ID uses 1–160
letters, digits, periods, underscores or hyphens. The values `.`, `..` and URLs
are rejected. The server rechecks website session, account and permissions
together with the current machine policy, then returns exactly
`ok`, `authorized`, `snapshotId`, `actorId`, `permissionVersion`,
`allowedResources` and `checkedAt`. Use the returned resources for this read.

Send JSON `{ "snapshotToken": "<w2>" }` to `verify-session` to check whether the
website session and aggregate permissions are still current. The only optional
field is `region`, which must match the token. The route checks the signed
snapshot, its expiry, the issuing process's ticket and the current website and
machine authority. It returns the same seven fields as `authorize-read`, with
all currently allowed aggregate resources in `allowedResources`. Responses
carry `Cache-Control: private, no-store`. This check can succeed before and
after `authorize-read` and preserves the ticket's original expiry. Use
`authorize-read` for one-time aggregate use and provider authorization.
An invalid machine credential or inactive website session returns `401`.
A proof, permission or machine policy rejection returns `403`. An unavailable
authority, disabled interface or unknown process ticket returns `503`.
`GET`, `HEAD`, `OPTIONS`, `PUT`, `PATCH` and `DELETE` return `405` with
`Allow: POST`.

### Single-object business reads

Send `clientId`, `domain`, `objectId`, `region`, `challenge` and an optional
`returnOrigin` to the grant route. Fetch `?format=key` for the key under
`libereal/staging/supervisor-business-grant/v2`. The resulting `b2` token has
purpose `monitor_business_grant` and the selected Monitor return origin as
audience. It embeds `apiProof`, a separate signed `b2api` token with purpose
`monitor_business_context_read` and fixed audience
`https://staging.libereal.cn/api/internal/harness/monitor/business`. Verify the
browser grant and its binding before making the machine request. The grant lasts
at most ten minutes and ends sooner when the website session or machine
credential expires. The older inquiry grant is valid only for its inquiry flow.

Set a nonempty `allowedDomains` list. Each entry requires the corresponding
nonempty per-client allowlist below. Omit allowlists for unconfigured object
kinds. An optional site-wide `pilotInquiryIds` list also applies to pricing.

| Domain | Object kind | Website permissions | Client allowlist |
| --- | --- | --- | --- |
| `pricing` | Inquiry | `admin.access` and `pricing.read` | `pilotPricingInquiryIds` |
| `order` | Order | `admin.access` and `orders.read` | `pilotOrderIds` |
| `purchase` | Order | `admin.access` and `purchases.read` | `pilotOrderIds` |
| `fulfillment` | Order | `admin.access` and `orders.read` | `pilotOrderIds` |
| `finance` | Order | `admin.access` and `finance.read` | `pilotOrderIds` |
| `after_sale` | After-sale case | `admin.access` and at least one of `orders.read`, `purchases.read` or `finance.read` | `pilotAfterSaleCaseIds` |

Pass the embedded `b2api` token as `x-libereal-harness-business-proof` on the
fixed domain and object GET. Leave the query string and body empty. Optional
`If-Match` accepts the quoted SHA-256 object version from a prior successful
response’s `ETag`. Use a fresh grant for each read, including a conditional read.

A successful response contains exactly `schemaVersion`, `tool`, `domain`,
`objectKind`, `objectId`, `objectVersion`, `siteOrigin`, `environment`,
`region`, `readAt`, `source`, `completeness` and `data`. The domain-specific
projection omits customer contact information, bank account details, receipt
attachments, raw remarks and sibling documents. After-sale reads without
`finance.read` omit monetary summaries and set `financialSummaryIncluded` to
`false`. See the [frozen v2 contract](../src/test/fixtures/harness-monitor-contract.v2.json)
for the domain field sets and synthetic examples.

### Revalidate authority before summarizing

Send `POST /api/internal/harness/monitor/business/[domain]/[id]/authorize-summarize`
for the exact domain and object from the context request. Use the same three
Harness authentication headers and the same `x-libereal-harness-business-proof`
header containing the `b2api` proof. Leave the query string empty. Send an
empty body or an empty JSON object `{}` with `Content-Type: application/json`.
The body limit is 128 bytes. Unexpected query fields or an invalid body
return `400`. An oversized body returns `413`.

A successful `200` response contains exactly `ok`, `authorized`, `grantId`,
`actorId`, `permissionVersion` and `checkedAt`. Both flags are `true` and
`checkedAt` is an ISO timestamp. The endpoint returns
`Cache-Control: private, no-store`, `Referrer-Policy: no-referrer` and
`X-Content-Type-Options: nosniff`.

The server checks the current machine policy, website session, account,
permission version and grant lifetime. It returns `401` after website sign-out
and `403` if permissions have changed, including loss of `finance.read` after
reading after-sale data. An unknown ticket returns `503`. The check can use a
valid ticket whose one-time context read has already been consumed. It leaves
that ticket’s read state intact and queries only the authority required to
make the decision. Use the original projection after a successful check.

### Rejections and retry behavior

The v2 machine routes return `Cache-Control: private, no-store`. A missing or
invalid machine credential, missing business proof or inactive website session
returns `401`. Ordinary website sign-out revokes that website session, and
outstanding v2 credentials bound to it stop working. A mismatched client, binding, region, permission, allowlist or
expired proof returns `403`. Only an authorized business request can discover
a missing object through `404`. Repeating a one-time read or presenting a
changed object version returns `409`. A disabled interface or unavailable current authority returns
`503`. A malformed request can return `400`, and oversized inputs can return
`413`. The error response carries a short `error` code.

The pilot stores confirmations and outstanding credentials in the issuing
website process. Route both pairing and machine reads to that process. A
pending confirmation is lost on restart, and a still-valid credential issued
by a different process or before restart fails closed with `503`. A consumed
credential cannot be used to repeat a workspace aggregate read or
business context read after a timeout or a lost response. Start a fresh
website confirmation with a new challenge before retrying either one-time
operation.

## Operational checks

Start event polling with a verified UTC `since` and then use the returned `nextCursor`. Cursors are specific to the client, environment, and inquiry scope. On 409, reconcile the source and saved receipt before selecting a new boundary. An authentication probe can read `GET /events` with a current UTC `since` and `limit=1`.

During rollback, stop new claims and revoke the relevant machine client or disable the API in the target environment through the existing deployment controls. Revocation returns 403 and disablement returns 503. A writer presenting an invalidated lease and fencing token receives a conflict. Retain existing records and reconcile any unknown result before giving a different worker ownership.
