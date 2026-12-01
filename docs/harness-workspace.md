# Libereal business workspace

The workspace is available at `/admin/harness` under the existing authenticated
admin layout. Its four views are Home, Finance, Marketing, and AI & Agents.
Every view has a supervisor conversation entry. The AI view gives conversation
the main workspace, with business agent reports alongside it. One conversation
instance remains mounted when changing views, so drafts and in-flight sends
continue; changing the verified identity/permission scope or thread resets them.

## Preparation and continuation for the next iteration

Updated **2026-12-01** after the owner reported M4's successful real-call
acceptance in both regions and M5 installation with browser binding still pending.
The implementation
described elsewhere in this document remains the Public workspace candidate;
the host report does not prove that this entire
candidate was deployed. M1's interface and ownership decisions are recorded in
[the supervisor conversation contract](harness-conversation-contract.md).
See the M2-M5 readbacks below for completed host outcomes, isolated-test evidence
and the next execution scope. The running Monitor is now reported to have M5
installed. Its live delegation acceptance did not start because the binding
confirmation expired without a callback. The next authorized step is one
international-region read-only supervisor delegation after fresh binding.

The user confirms that the Harness is based on Deep Agents. Preserve that
foundation and the Mac runtime. The original UI review used Public candidate
`64090ad71b143b326f02075ae243059d55a2d303`. The owner has since supplied the Mac
inventory, including installed versions, successful regional doctor checks,
the running HTTPS monitor, and unpublished monitor/account/provider changes.
Their exact runtime details remain in the original private host handoff. This
Public documentation records the supplied result; it does not claim a separate
Mac run from the cloud authoring session.

### Confirmed product scope

Keep four top-level views and six functional panels:

| Top-level view | Functional panels and purpose |
| --- | --- |
| Home | Business overview is the default: real business status, supervisor brief, decisions, goals and blockers |
| Finance | Receivables, aging, reconciliation and invoice follow-up backed by existing authoritative records |
| Marketing | Customer/inquiry changes, promotion status/dates, follow-up and business results |
| AI & Agents | Supervisor conversation; business team/direct and task-based collaboration chats; agent profile and model configuration |

Agent profiles retain stable identity, role, tools, knowledge and results while
allowing supported per-agent model choices. A transient SDK subagent is not
automatically a permanent business-team member. Reuse an existing registry if
available; only add minimal identity registration if it is actually missing.

**Owner correction, 2026-11-30:** the currently running Harness palette is
approved and must carry into the new panels. Table content surfaces are pale
green; do not replace them with white fills or apply a blanket white-card rule.
Read the running theme's exact semantic token values and state variants before
changing presentation. Preserve its light-green and dark-blue appearance and
the main site's light/dark/system preference. The earlier proposed white-card
description is superseded. Map at the host integration layer and preserve the
original vendor theme; do not guess replacement colors from an upstream demo.

The owner subsequently confirmed these values from the running page: table
content `#ECFDF5`, table header `#DCFCE7`, hover `#D1FAE5`, selected control
`#BBF7D0`. These are distinct semantic roles, not a blanket color for every card
or table-selection state. The complete light/dark mapping is in the host
handoff; use it when wiring the host theme. M1 records the mapping and does not
claim that the candidate CSS or deployed page has already changed.

Promotional images are created in ChatGPT. Check the existing promotion/asset
association entry before adding a minimal reference adapter; an image field or
upload workflow has not been established by the current display contract. This
iteration does not add an image-generation API or a separate asset-management
product.

### Reuse before custom code

- Follow the [official BoardUI entry inventory](boardui-source-review.md).
  Its Skill/MCP assist development; free components supply the interface.
- Reuse compatible Deep Agents tools, Skills, model integrations and subagent
  mechanisms, and LangGraph persistence. Keep Phase 1-8 controls and stable
  operations where they already work.
- Evaluate the official frontend SDK against the actual locked versions.
  Current docs use `@langchain/react`; custom HTTP/SSE servers can use its
  `HttpAgentServerAdapter`. Do not mix old SDK examples, upgrade automatically,
  or maintain competing send/stop/reconcile logic beside the existing UI.
- Match SDK and integration documentation to the runtime's actual language and
  locked versions. Python-specific MCP/Profiles APIs are reference material,
  not prerequisites for a TypeScript runtime. Verify supported APIs before
  choosing them; optional Profiles are not a requirement for model settings.
- Runtime Skills/tools and coding-assistant plugins are different resources.
  Neither replaces business identity, scope, approvals, idempotency or receipts.

Official references checked in preparation: [Deep Agents](https://docs.langchain.com/oss/python/deepagents/overview),
[Skills](https://docs.langchain.com/oss/python/deepagents/skills),
[frontend](https://docs.langchain.com/oss/javascript/deepagents/frontend/overview),
[transports](https://reference.langchain.com/javascript/langchain-react/transports),
[persistence](https://docs.langchain.com/oss/python/langgraph/persistence),
[MCP](https://docs.langchain.com/oss/python/langchain/mcp),
[Profiles](https://docs.langchain.com/oss/python/deepagents/profiles),
[coding plugins](https://github.com/langchain-ai/langchain-plugins).

### Next action and completion sequence

1. **M0 - Verify current runtime and reusable capabilities.** Record actual
   revisions, locked versions, existing threads/runs/streams/stop/resume,
   persistence, registry, models and tool interfaces. Classify each as existing,
   needing connection, or missing. Do not rebuild from a presumed absence.
2. **M1 - Confirm page and interface ownership.** Map the six panels and shared
   business references to real sources. Keep business facts on the website and
   durable conversation/execution on the Mac.
3. **M2 - Connect one real supervisor conversation.** Verify durable history,
   reconnect/replay, deduplicated sends, unknown outcomes, interruption and scope
   isolation through a meaningful business read.
4. **M3 - Connect profiles, roster and agent-specific conversation.** Bind stable
   agent IDs to real configuration, threads, tasks and results.
5. **M4 - Connect per-agent model configuration.** Match saved and effective
   versions; preserve running-task configuration snapshots and server-side keys.
6. **M5 - Complete one task-based business collaboration.** Reuse current tools,
   delegation and task control; distinguish preparation, approval and actual
   business completion.
7. **M6 - Deliver the redesigned UI in the actual Mac Monitor.** Adapt the
   prepared BoardUI components and verified capabilities across Home,
   Finance, Marketing and AI & Agents. Keep Home as the business overview,
   preserve the approved pale-green tables and dark-blue theme, and connect
   business results with explicit source definitions, data scope and traceable
   links. A Public candidate or backend completion alone is not UI delivery.
8. **M7 - Verify the actual candidate and integration environment.** Review
   themes, desktop/narrow layouts, real conversation and business outcomes.
   Source checks, previews, Mac connectivity and deployment are separate claims.

Every item starts with a short reuse decision: existing code, official resource
and version, compatibility, actual gap, smallest adaptation, acceptance. One
code author implements; other agents may research and review. On handoff, update
the actual revision, completed result, outstanding uncertainty and next action
here. These documents and scoped AGENTS are the continuation source; conversation
memory and a local clone alone are insufficient.

**Preparation state, 2026-11-30:** M0 is complete on the basis of the owner's
Mac readback and update to the original host handoff. Default doctor checks
completed successfully for both configured regions; they did not perform a
model call or prove the conversation service. The report confirms existing
business threads/tools and regional models, and identifies the missing generic
supervisor service, browser streaming/history/run cancellation, persistent
roster/delegation and per-agent model configuration. Do not restart the same M0
inventory solely because the documentation author uses a cloud terminal.

M1 defines the panel/data ownership, minimal conversation semantics,
identity/permission mapping, official SDK reuse and confirmed theme roles.
Its source review found a concrete read-only integration gap: the existing
inquiry context GET calls `settleExpiredQuotes` and can update business rows
and create notifications. The first M2 business adapter must use an explicit
read-only projection, not that unchanged route or the full write-capable
inquiry Worker.

**M2 website prerequisite, 2026-11-30:** the context service now has a read-only
projection that preserves stored statuses, hashes and inquiry versions and adds
separate effective statuses and an observation time. The supervisor binding
must use `/api/internal/harness/inquiries/[id]/context/read-only`, hardwired to
that projection, with no fallback. The distinct path avoids an older deployment
silently ignoring the newly added query-mode option. Existing Worker requests
without a mode keep their settlement behavior.

Verification in the cloud checkout used the repository-pinned Node `26.13.0`
and the unchanged lockfile. Before the fix, the expired-quote regression
changed its inquiry version and the invalid-mode request returned 200; both
failed their assertions. The updated existing inquiry API suite passed all
13 tests against its isolated synthetic SQLite database. TypeScript and
targeted ESLint checks passed. This does not establish a deployed website
route, a Mac model call or a functioning supervisor conversation.

**Earlier Mac M2 readback, 2026-11-30:** the owner reported that the supervisor's four
read-only inquiry tools are wired locally. Context uses the fixed
`/context/read-only` path and propagates errors without a legacy fallback.
Mac TypeScript checks passed, targeted tests passed 3/3, and non-Monitor tests
passed 40/40. The 23 Monitor tests could not run because that execution
environment denied loopback listeners; they are not recorded as passes. The
running monitor was not restarted and these local changes were not pushed.
This records the owner's readback, not a separate Mac run from this checkout.

At that earlier checkpoint, the conversation service was unconnected, the
staging deployment lacked the fixed read-only route, and the Mac account was
not yet bound to an authorized website identity and selected inquiry. The
latest owner readback below supersedes those execution blockers.
Website `requireAdmin` and current
permission resolution can be reused; `/api/admin/access?view=current` is a
session-authenticated UI response, not a portable authorization grant. Machine
credentials, copied permission arrays and matching account emails do not prove
human authority. Read the unpublished Mac account implementation before
selecting that binding. The ordinary inquiry GET is not an authorization probe
because it still settles expiry.

PR #53 targets `codex/harness-m2-inquiry-tools-20261124`. Its head had no GitHub
workflow runs or submitted reviews when checked after this Mac readback; the
CI pull-request branch filter does not include that target. The bounded website
fix was promoted serially in [PR #54](https://github.com/rushidea/libereal-public/pull/54)
through the existing `staging-main` integration path, whose pull requests already
run the required CI. Reviewed candidate `d75173d8efa4c81b87797687ee8eb44a51681fa1`
contains the five reviewed fix files and the approved repository-guidance
removal; no workflow or dependency change is required. Before promotion, the service,
legacy context route, test file and machine API documentation in `staging-main`
were verified byte-identical to their pre-fix versions. This permits reuse of
the reviewed fix without including the separate workspace UI changes.

All six jobs in [GitHub CI run 46367006355](https://github.com/rushidea/libereal-public/actions/runs/46367006355)
completed successfully: unit tests (329 files, 2617 tests), end-to-end tests
(51 tests), security audit, catalog/search/promotion validation, lint/type
checks and build. PR #54 was then merged into `staging-main` at
`18a2d1057bbba757ee2b61991385887219563e5c`. These results verify that exact
source candidate; they do not replace the Mac's blocked Monitor checks or
establish a functioning supervisor conversation.

**Latest M2 deployment and conversation readback, 2026-11-30:** the owner reports
that staging was built, formally verified offline and switched to the new
release. A fresh snapshot was taken after the previous service stopped. The
existing staging database was retained, with zero new migrations; the previous
application and rollback service configuration were preserved. Exact release
identity, artifact evidence and rollback details remain in the original private
host handoff. Do not infer a new Public commit from a shortened host release
identifier.

The owner reports one completed supervisor conversation against an authorized
real inquiry, using an administrator binding from Chrome. All four read-only
tool receipts referenced the same observed inquiry version. The supervisor
created one reply, and a page reload restored the same persisted record.
The owner reports that the inquiry, its details, quotes, feedback and orders
were unchanged.
The temporary identity was revoked and the original permission policy restored.
Do not copy the real inquiry identifier or private deployment records into
this Public repository.

The demonstrated outcome is a deployed staging prerequisite and one live,
read-only supervisor conversation with history restoration. Targeted stopping
and disconnect deduplication passed isolated tests according to the owner;
they were not exercised during the single normally completed real inquiry run.
Keep those verification environments distinct. The report does not establish
the result of all previously blocked Monitor tests, every reconnect/replay or
unknown-send scenario, production readiness, or permanent access for the
revoked temporary identity. These are evidence boundaries, not newly observed
failures or reasons to repeat the completed normal-path run.

**M3 implementation and host acceptance readback, 2026-12-01:** the owner
previously reported 77 passing tests and independent review of the isolated
candidate. The roster reuses the supervisor and seven business-domain
identities, and profiles read actual configuration. The latest report confirms
a controlled Monitor restart after it was idle, preserving the state database,
accounts, conversations and rollback source.

The owner reports a successful Chrome flow from the roster to the inquiry
agent's profile, independent question and answer, reload recovery, and return
to the original supervisor conversation. Each of the four read-only tools ran
once; their receipts referenced the same inquiry version. The new conversation
and supervisor history were stored separately, and the original supervisor
record remained byte-identical. The five inspected business tables were
unchanged. The temporary identity was revoked, and a request using the old
binding returned 403. Two read-only reviewers checked release and conversation
results. Record M3 as host acceptance passed on this owner readback; do not
expand M2's isolated stopping/reconnection evidence into live verification.

**Earlier M4 isolated candidate readback, 2026-12-01:** the owner reported 79 passing tests
and independent review. Supervisor and inquiry-agent model settings distinguish
saved and effective configuration versions, while running requests retain
their start-time model configuration. Each region currently has one default
model; alternate selection has been checked with simulated requests. At that
checkpoint, the live Monitor remained on M3. Read exact candidate identity and
host implementation from the original handoff; this Public checkout does not
contain or independently verify the reported Mac changes.

**M4 installation readback, 2026-12-01:** the owner reports installation
and a controlled restart after the Monitor was idle. Independent review checked
the installed version and M3 rollback files; the original accounts, state
database and conversation history were retained. The China-region inquiry
agent and international-region supervisor each saved their existing default
model setting, and a refresh read back the same saved version. Exact private
configuration identifiers remain in the host handoff. At that checkpoint,
neither region had a model-call receipt. Saving and reloading a setting
does not establish that a real run used it.

**Earlier M4 binding-attempt readback, 2026-12-01:** the owner reported that both
Chrome administrator-binding confirmations remained incomplete. Neither region
sent a model request, and no new run identifier or model response receipt was
created. This is an unfinished binding step, not an observed model-call failure.
The short-lived identity was revoked; an actual read-only context request using
the old credential returned `401 INVALID_CREDENTIALS`. The original permission
policy was restored, and the five related business tables, original conversation
history and both saved configuration versions were verified unchanged. Two
read-only reviewers checked the result, recorded in the original host handoff.

**M4 real-call acceptance readback, 2026-12-01:** the owner identified the
earlier blocker as the staging website awaiting the administrator's confirmation
of the Monitor session's inquiry binding. Both regions separately completed
that confirmation and the Monitor callback. Each then sent a real request with
its selected default model configuration, saved a response, and restored the same
record after refresh. Each run had four read-only receipts; all eight referenced
the same inquiry version. The runs used their selected providers without
fallback. Exact run identifiers and saved-to-run configuration mappings remain
in the original private handoff. These configuration identifiers represent
different records and are not required to be identical strings.

The runtime ledger did not retain an independent provider response identifier
or the response's model field. Record the configured request target and the
received answer without claiming independent verification of the model identity
from provider response metadata. The international run's initial website read
timed out; the four read-only checks succeeded before the model request was
submitted. That recovered read is not an outstanding model-call failure.

The owner reports that the temporary identity was revoked and the old credential
returned `401 INVALID_CREDENTIALS` on the read-only context route. The original
permission policy, five related business tables, earlier conversation records
and both saved model settings were unchanged; independent review passed.
Accept M4's default-model configuration and real-call path on this readback.
In-flight configuration freezing and alternate-provider/model switching remain
isolated-test evidence. This acceptance does not require repeating either real
default-model run or broadening the model/provider scope.

**M5 isolated candidate readback, 2026-12-01:** the owner reports that the first
read-only supervisor-delegation candidate passed 80 isolated tests and independent
review. At that checkpoint, the live Monitor still ran M4. Candidate tests do not
establish host installation or successful live delegation.

**M5 installation and interrupted binding readback, 2026-12-01:** the owner
reports that M5 is installed and the M4 rollback source is retained. After result
return and supervisor aggregation were completed, 80 tests and independent review
passed. The binding window expired before a callback arrived; new delegations,
runs and model calls were all zero. The temporary identity was revoked and the old
credential returned `401 INVALID_CREDENTIALS`. The five business tables, four
earlier conversation records and both regional model configurations were unchanged.
Exact runtime revision and process details remain in the original private handoff.
This is pending administrator confirmation, not an observed delegation failure.

The remaining authorized host scope is one international-region read-only
supervisor-to-inquiry-agent-to-supervisor run on the installed M5 version, using
the existing default configuration and designated inquiry. Coordinate the fresh
binding window with the administrator's readiness to confirm it, rather than
starting another expiring window while the administrator is unavailable. Follow
the existing issuance, binding and expiry flow for one fresh short-lived identity
limited to the original administrator and four read-only operations. Confirm the
Monitor callback and effective binding before dispatch. Delegation must retain
the verified human, region, machine and inquiry scope. This readback provides no
reason to reinstall M5 or repeat its entire isolated test suite.

Start the business question in the supervisor conversation. Verify an actual
supervisor dispatch, inquiry-agent execution, returned child result and final
supervisor answer through the existing linked task/run records. Manually opening
the agent's direct conversation does not establish delegation. The child's read
receipts must identify the authorized inquiry and a consistent version; the
supervisor's answer must use those results and identify next actions or blockers.
Completing this read-only task must not imply that a quote was sent or an order
was completed. If a send outcome is unknown, inspect the existing task state
before retrying instead of creating a second delegation.

Verify that refresh restores this task relationship and answer, earlier supervisor
messages and independent agent conversations remain intact, and the same five
business tables and saved model settings are unchanged. Revoke the temporary
identity after success or interruption and restore temporary permission changes.
This acceptance is one real read-only delegation, not a seven-domain or two-region
matrix; it does not include business writes, production release or live failover
testing. Retain isolated-test labels where no host observation exists.

Continue using the actual host registry, model factory, tool scopes, delegation
and persisted conversation mechanisms. M6 UI implementation and business-panel
integration follow M5's host acceptance; M7 checks the integrated visual and
business experience. This documentation update does not assert delivery to the Mac
execution conversation, host installation, identity issuance or a model call.

This cloud checkout still lacks the Mac's unpublished source and original host
handoff. The latest status is the owner's real-execution readback, not an
independent host run performed from this checkout.

The runtime's existing canonical host handoff remains authoritative for its
execution state. This section records Public source preparation, verification
and attributed owner readbacks; do not create a competing runtime state file
when the host handoff is temporarily inaccessible.

## Free components and provenance

The presentation layer is built from the pinned **free BoardUI source** after
complete source reading, replacing the first candidate's independent CSS skin.

| Local integration | Upstream resources |
| --- | --- |
| Scoped design system | Complete original theme, typography and global component recipes |
| Workspace and navigation | AppShell geometry, floating DashboardSidebar, Breadcrumb, Avatar, SearchField |
| Business metrics and charts | Plain StatCards, RevenueChartCard and OrdersChartCard recipes with Recharts |
| Business tables | DataTableExample adapted to generic data; real Table, TanStack sorting/pagination, Select and SearchField |
| Supervisor conversation | AgentChat framing, AgentComposer, AgentThinking and ComposerLoader; existing Libereal conversation state machine |
| Shared interactions | Button, IconButton, Chip, StatusDot, Tooltip, Drawer, Modal, Skeleton, ScrollFade, direction provider and original cx utilities |

Upstream: https://github.com/BoardUI/boardui/tree/c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89

The source review and full 207-file inventory are in
[boardui-source-review.md](boardui-source-review.md) and
[boardui-source-inventory.json](boardui-source-inventory.json). File-level source
paths, upstream SHA-256 hashes and adaptation notes are in
`src/components/boardui/upstream.json`. The original three CSS files are unchanged.

BoardUI's MIT notice is shipped in `public/licenses/BoardUI-MIT.txt`.
The added UI dependencies are React Aria, TanStack Table, Remix Icon, tailwind-merge
and locally embedded Inter; they retain their own licenses. Inter uses OFL 1.1;
the pinned Remix Icon 4.9.0 uses **Remix Icon License v1.0**, not MIT. Their full
notices are in `public/licenses/Inter-OFL.txt` and
`public/licenses/Remix-Icon-License.txt`. The offline exporter also gathers the
actual bundled dependency licenses and notices. No Pro purchase, paid assets,
subscription, model SDK or hosted model service is added.

Original component structure, semantic palette, composite typography and sizing
are retained. Adaptations remove demo metrics, fake actions and provider defaults;
add Chinese/IME support; connect host-owned data; and preserve explicit unknown
states. Charts expose full values for touch/keyboard and in a detail table.
KPI columns respond to available container width without shrinking currency text.

`npm run harness:styles` compiles the original design resources into an isolated
`.boardui-scope`. It namespaces Tailwind internal properties/keyframes, keeps
Aria overlays in the same scope, preserves the source mobile input override,
and converts declaration lengths from rem to the original 16px basis because
the existing storefront uses an 18px root. The site root font is unchanged.
The standard build, preview and offline export regenerate this stylesheet.
Only `/admin/harness` uses the workspace shell instead of the storefront header;
existing authentication and the AdminShell MFA notice remain in place.

## Website data already connected in the candidate

The browser uses the current user's website session. It first reads
`GET /api/admin/access?view=current` and then uses these existing endpoints:

| Endpoint | Displayed content | Required permission |
| --- | --- | --- |
| `GET /api/admin/analytics` | Business counts, daily order amount series, receivable aging | `admin.access`; fields remain server-filtered |
| `GET /api/admin/orders?page=1&pageSize=12` | Recent orders and authoritative order statuses | `orders.read` |
| `GET /api/admin/finance?attention=1` | Supplier reconciliation differences and invoice follow-ups | `finance.read` |
| `GET /api/admin/promotions` | Existing configured promotions | `pricing.read` |

These reads do not submit AI tasks, settle inquiry expiration, execute approvals,
send communications, alter prices, or write financial records. Actions that
require business decisions open the existing business page; the dashboard does
not bypass its preview, permission, MFA, approval or receipt handling.

Financial and reporting details:

- Receivable book totals include any original principal requiring reconciliation.
  The UI labels that scope and shows the server's separate aging bucket.
- The order chart sums the API's daily values: additions minus cancellations
  and closures, floored at zero for each day. This is not actual cash received
  and is not a new accounting calculation.
- Inquiry, quote-related and linked-order counts have different populations.
  The dashboard does not derive a same-cohort conversion rate from them.
- Order filtering searches only the currently loaded recent rows. The UI shows
  both the loaded count and the API total, and links to the full order list.
- The finance attention endpoint is limited to 100 rows. Its displayed row count
  is not used as a company-wide total.
- An enabled promotion is shown separately from its configured dates. The
  dashboard does not claim that it applies to a particular quotation.
- Missing, denied, malformed and failed data remain unavailable; they do not
  become zero, completed business, or fabricated growth percentages.

## Supervisor and team integration

This candidate provides the UI and typed contracts in
`src/components/harness-workspace/contracts.ts`. The website adapter does not
provide a supervisor transport, agent roster or centralized decision feed.
Those areas are explicitly unavailable until their actual host adapters exist.
The existing one-shot AI task endpoint is not presented as persistent chat.

A Mac host can render the same `HarnessWorkspace` with:

1. A `scopeKey` identifying the verified actor, region and permission snapshot.
   Change it when access is revoked or its effective scope changes.
2. A server-owned `ConversationState` with the actual thread identity and
   persisted history. The browser does not keep another authoritative history.
3. `ConversationActions.send`, with the client message identity persisted and
   deduplicated by the host, and a read-only `reconcile` action for an unknown
   result. Reconciliation must not resend the message or create a new identity.
4. Actual agent reports and decision records, with their original business
   references. An execution success alone does not establish a business outcome.
5. A website-authorized business data adapter. Do not expose model credentials,
   substitute a machine identity for the human, or add an arbitrary URL proxy.

Drafts, business references, pending messages and send locks are scoped to the
actor/permission scope and thread. Late responses from a closed scope do not
clear the next scope's draft. The website adapter clears derived context when
a refresh confirms a permission change or an authentication failure.

This UI commit does not change Mac runtime ownership, start a supervisor,
install a local package, change a release source pin, or deploy the website.
The existing release assembly must include the candidate's verified Public
revision before any deployed surface can be claimed to use this UI.

## Local, synthetic interactive preview

Use the repository-pinned Node version and install the existing lockfile:

```sh
npm ci
npm run harness:preview
```

Open `http://127.0.0.1:4173/`. The preview uses the **same React components** as
the application. All business numbers, messages, agents and decisions in
`tools/harness-workspace-preview/fixtures.ts` are synthetic. The preview banner
labels them; no application route imports this fixture. Sending a preview
message only demonstrates the interface and calls no model or business API.

The preview includes all four views, light and dark themes, small-screen
layouts, business references, and unavailable/error states. It intercepts
business navigation so sample records cannot trigger real operations.

To export the same synthetic interface as a single offline file:

```sh
npm run harness:preview:export -- /absolute/path/preview.html
```

The exported file embeds JavaScript, CSS, the Inter font and dependency notices. It
does not fetch website data or use a model. This is a review artifact, not a
deployment or installed Mac application.

## Focused verification

```sh
npx vitest run src/test/harness-workspace.test.tsx
npm run typecheck
npm run harness:styles
npx eslint src/components/harness-workspace src/components/boardui src/test/harness-workspace.test.tsx tools/harness-workspace-preview
```

Tests cover withheld values versus zero, permission-gated reads, revoked access,
payment observation shape, canonical business links, Chinese input composition,
unknown message outcomes, late responses across threads, sends across all four
views, search focus, and actual Select/Drawer portal placement. The copied
upstream primitives retain their source style. The TanStack controller is
explicitly outside React Compiler memoization; its mutable functions remain
inside the table component rather than being passed to memoized consumers.
These checks and the synthetic preview do not establish a real supervisor
conversation, real business completion or a deployed Mac version.

DOM tests do not establish visual fidelity. This revision has no browser
screenshot acceptance: preview rendering was unavailable in the execution
environment. Review the offline artifact in an authorized browser before calling
its visual/mobile layout verified.
