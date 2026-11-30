# M1: supervisor conversation and panel ownership

Updated 2026-11-30. This is the interface baseline for the existing Harness
workspace. The owner has completed Mac M0 and updated the original private
`HANDOFF_CURRENT.md`. This document remains the M1 interface contract; current
implementation evidence is in the original host handoff and the latest owner
readback in [the workspace continuation](harness-workspace.md). It does not
replace that handoff or independently verify the host implementation.

M1 keeps the existing TypeScript Deep Agents runtime, regional provider
configuration, business tools, HTTPS monitor, account sessions and BoardUI
components. Mac-local changes absent from GitHub must be read in place before
implementation. A remote checkout cannot stand in for those changes.

## First connected outcome

An authorized operator opens one existing inquiry in a supervisor conversation
and asks for its current progress, missing information and human decisions.
The response cites the original inquiry and observed record version. Reloading
the page restores the conversation; an interrupted connection can reattach
without resubmitting the question; Stop targets only its current run.

Business records are read-only in this first outcome. Persisting chat messages,
submission receipts, run state and checkpoints is part of the conversation
lifecycle and is allowed. The business website remains authoritative for
prices, inquiry status, approvals, deliveries and financial records.

## Panel and data ownership

| Panel | Authoritative source | Interface ownership |
| --- | --- | --- |
| Business overview | Existing analytics/orders and original business records | Website permission-filtered reads; Mac supervisor reports are separately identified |
| Finance | Existing finance attention, receivable and aging records | Website; retain the current loaded-row/amount definitions |
| Marketing | Existing promotion dates/status and inquiry/customer counts | Website; promotion enabled state does not prove quote applicability |
| Supervisor conversation | Mac threads, runs and LangGraph state | Existing Mac monitor service and a thin frontend adapter |
| Business team | Actual registered identities, responsibilities and work | Mac; seven business domains do not by themselves supply a persistent roster API |
| Agent profile/model configuration | Actual agent identity and effective runtime configuration | Mac; region-level model configuration already exists, per-agent persistence is later work |

The default homepage remains the business overview. One supervisor entry spans
the views. Business references identify original records and preserve their
permission checks. Existing display contracts stay in
`src/components/harness-workspace/contracts.ts`.

## Reuse decision

| Requirement | Existing resource | Smallest additional work |
| --- | --- | --- |
| Conversation presentation | `ConversationPanel`, `HarnessWorkspace`, BoardUI AgentComposer/AgentThinking | Supply real host state/actions; retain the mounted conversation and current draft handling |
| State persistence | Runtime SQLite checkpointer and stable `thread_id` | Bind supervisor threads to verified identities and business scope |
| Live messages | LangGraph TypeScript streaming; official `@langchain/react` transport | Adapt the existing monitor to the supported protocol and project its output into the existing UI contract |
| Unknown sends | Existing `clientMessageId`, `pending`, `send` and `reconcile` | Persist a server submission receipt and query it without resending |
| Business reads | Existing inquiry, feedback, supplier-evidence and status services; explicit context read-only route | Bind the Mac supervisor to the fixed read-only path and permitted tool subset below |
| Model selection for this outcome | Existing regional model/provider factory | Use the effective region configuration and existing failover path; do not introduce a second provider factory |
| Theme | Running host theme; BoardUI semantic tokens | Map the confirmed roles in a host-owned theme layer |

### Official frontend transport

Prefer `HttpAgentServerAdapter` with `useStream` for a custom Mac HTTP/SSE
backend that implements the Agent Streaming Protocol. Keep the existing
monitor; the adapter does not require importing an entire example server or
deploying a hosted Agent Server. The actual command, stream and state paths
must be configured from the selected adapter version and local router.

Public currently has no `@langchain/react` dependency. Resolve and lock a
compatible version during M2, before coding against its exact API. Do not
upgrade the runtime just because an example uses newer packages. The official
custom-backend example inspected on this date declares LangGraph `^1.7.2`, SDK
`^1.15.0` and React SDK `^1.2.13`; matching version ranges is evidence for
evaluation, not a completed Libereal compatibility or streaming check.

If selected, the SDK owns transport, message projection and stream lifecycle.
The existing UI keeps drafts, business references and pending-submission
presentation. Use server-authoritative message echoes (`optimistic: false`)
and one projection into `ConversationState`, without a second SSE reducer or
parallel authoritative browser message history.

SQLite checkpoints persist graph state. They do not automatically persist
every browser stream event. Reconnection needs protocol-compatible event
identity/order and replay or a supported snapshot rehydration path. Do not
claim replay merely because a checkpointer exists. The official demo's
in-process replay buffer and run-start-only command handler are examples, not
the complete durable/authenticated service needed here.
`HttpAgentServerAdapter` must satisfy the selected version's replay contract;
snapshot fallback is valid only through a reset/rehydration flow that version
explicitly supports, not as a substitute for active-subscription event replay.

## Minimum interface semantics

These are required operations, not claims that particular HTTP URLs already
exist. Bind them to the local router and the selected SDK's actual methods.

| Operation | Inputs and server responsibility | Meaning at the UI boundary |
| --- | --- | --- |
| Open/create/list a thread | Authenticated account, selected region, validated inquiry context; issue or check a real thread identity | Return the actor-bound thread, current messages and current run status |
| Load history | Authorized thread identity and pagination when required | Project current persisted messages with stable IDs; do not concatenate full checkpoint snapshots |
| Send | Existing `SendRequest`: client message ID, thread ID, text, optional display reference | `accepted` follows durable server acceptance and a real run identity; it does not mean the reply or business work is complete |
| Reconcile | Original actor/thread/client message ID | Read the original acceptance/rejection outcome; no resubmission, new ID or model call |
| Subscribe/reconnect | Authorized thread/run plus supported server cursor | Replay/rehydrate once, apply stable message/event identities, then follow live output; reconnect never starts another run |
| Stop | Explicit authorized thread ID and run ID | Request cancellation, then report the observed terminal state; transport disconnection alone is not stopped execution |

The server deduplicates by its verified principal/region/thread and original
client message ID. Reuse of that identity with changed content is a conflict.
An acceptance receipt must survive a lost response. A temporary missing lookup
does not by itself prove that an earlier send was rejected. Until the original
outcome is resolved, preserve the pending identity rather than issuing a fresh
submission.
Reload must recover the server-confirmed run and submission outcome together
with the original client message ID. If a pending outcome cannot be recovered,
keep it unresolved rather than infer rejection or silently submit a new ID.
Any client-side pending identifier used for recovery stays scoped to the
verified actor/region/thread and is not an authoritative conversation history.

`ConversationActions.stop` can initially capture the current run identity in
the host adapter. Its present `() => void` type is not evidence of a complete
cancel API. The adapter must handle failures and update host-owned state; add
an explicit cancel result to the contract only if the UI needs that extension.
Stopping a supervisor run must not stop the entire event Worker or reinterpret
process SIGTERM/drain behavior as a successful chat cancellation.
The SDK becoming idle or reporting `isLoading=false` after `stop()` is not
proof of server termination. Display a stopped result only after a server
receipt or a terminal-state query confirms it.

Only user-visible messages, appropriate tool summaries and permitted business
references reach the UI. Raw checkpoints, credentials, hidden instructions and
unfiltered internal tool data are not the conversation display contract.

## Identity and permission binding

The website currently uses `admin.access` for the workspace and
`inquiries.read` for human inquiry access. The machine tool API uses
`inquiry.read` and checks the machine client, environment, credential status
and allowed inquiry scope. These are separate checks.

The Mac service must derive the actor from its already implemented account
session, bind it to the website-authorized inquiry scope, and enforce that
binding for sends, history, stream subscriptions, reconnect and cancellation.
Possession of a machine credential does not grant the human arbitrary inquiry
access. Do not invent new cookie names, login routes, token exchange, CORS or
CSRF details before reading the unpublished monitor/account code.

`scopeKey` is a UI invalidation key, not an authentication credential. Derive
it from the verified actor, region and effective permission snapshot. Changing
that scope or `threadId` resets existing draft/pending/display state and
isolates late responses. The browser's `reference.id`, label and URL are
untrusted context; the server resolves and authorizes the actual business
object. `businessHref` only restricts navigation destinations.

For the first connection, serve the reused UI and conversation endpoints from
the existing Mac monitor origin and reuse its account session. Website business
tools continue to run through the existing server-side client. The shared UI
may later be hosted on the website through an authorized bridge; a deployed
browser must not blindly fetch its own loopback address or receive machine or
model credentials. No new bridge is implied by this M1 decision.

## Read-only inquiry correction and remaining host binding

Source evidence: `getInquiryContextForHarness()` in
`src/lib/harness-tools/inquiry-tools-service.ts` calls `settleExpiredQuotes()`.
`src/lib/quote-expiry-settle.ts` updates Quote/Inquiry statuses and creates
customer notifications. The current context GET is therefore not a purely
read-only business tool. The ordinary inquiry-detail GET also uses this
settlement path; substituting that endpoint is not a fix.

The M2 website prerequisite now implements the explicit read-only projection
while preserving the existing Worker path. Bind the supervisor to
`GET /api/internal/harness/inquiries/[id]/context/read-only`, which uses the
same machine authentication and inquiry scope, accepts no query parameters,
and hardwires the read-only service mode. The model must not select the URL,
mode or an inquiry outside the verified actor's scope. An unavailable route
must remain unavailable, with no fallback to the expiry-settling context path.

The original query-only proposal was strengthened during implementation:
the pre-change handler was observed to ignore a supplied mode and perform
settlement. A response marker cannot prevent that earlier write. The distinct
path therefore protects an updated Mac client from an older website handler.
The patched `/context` also accepts exactly one `mode=read_only` value and
rejects invalid or duplicate values, but that option is not the supervisor
compatibility boundary. Actual website deployment and Mac binding remain
separate from this source change.

The read-only projection reuses the current queries and pure
`effectiveInquiryStatus()` / `presentedQuoteStatus()` helpers. Preserve stored
`status`, `inquiryVersion` and quote `contentHash`; separately expose the
time-derived `effectiveStatus` and `data.observedAt`. `quoteContentHash()`
includes the quote status, so overwriting the stored status before hashing
would create a misleading version. Observation time is shared by the derived
fields; the existing separate database queries do not promise an atomic
snapshot during concurrent business writes.

The first supervisor tool set is limited to:

- `get_inquiry_context` through the fixed `/context/read-only` path;
- `get_customer_feedback`;
- `get_supplier_quote_evidence`;
- `get_inquiry_human_actions` through the existing status read.

The latter three paths and `computeInquiryVersion()` were inspected as reads
and pure projections in the current Public source. Preserve that property when
binding the current local implementation. The complete inquiry Worker also
has a supplier-review preparation tool and must not be exposed unchanged as
this read-only supervisor. Lease writes and quote-preview actions are outside
the first conversational read.

## Theme mapping

Owner-confirmed values from the running Mac page:

| Semantic role | Light value | Integration rule |
| --- | --- | --- |
| Table content surface | `#ECFDF5` | Preserve pale-green cells/body; do not substitute a white-card default |
| Table header surface | `#DCFCE7` | Map the header separately from the body |
| Hover surface | `#D1FAE5` | Apply the existing host hover role to the matching interaction |
| Selected control surface | `#BBF7D0` | Preserve the control role; do not assume it also defines selected table rows |

The original host handoff holds the complete light and dark-blue theme. Copy
its exact semantic roles into the host integration layer at implementation;
do not derive the missing dark values from these four colors. Preserve
light/dark/system preference, focus/readability and the scoped overlay theme.
BoardUI's original theme/typography/globals remain unchanged;
`workspace.css` remains layout-only. This contract records values and does not
claim that CSS or the running page was modified.

## M2 entry and continuation

The following is the original M2 implementation sequence. The owner has since
reported staging cutover, one real read-only supervisor conversation and
history restoration, with stopping and disconnect deduplication checked in
isolated tests. Read the current workspace continuation and host handoff before
acting on this sequence; do not restart work already completed on the Mac.

The next code author works in the actual Mac worktree, first reading the
existing `src/monitor-cli.ts`, request router, account/session validation,
region/profile selection and the related unpublished changes. Preserve them
and the existing provider/failover behavior. Resolve the concrete HTTP/auth
binding there; no repeat M0 inventory is needed without a material change.

Integrate the corrected read-only website route, then connect one authenticated
supervisor thread using the official protocol and current UI boundary. Judge
completion from the real inquiry read and observed conversation persistence,
reconnection and targeted cancellation. Source checks, a UI preview, a Mac
connection and a website deployment remain distinct results. Record actual
versions, results, remaining issues and the next action in the same original
host handoff.

## Sources checked for this decision

- Project: `contracts.ts`, `ConversationPanel.tsx`, `HarnessWorkspace.tsx`,
  `WebsiteHarnessWorkspace.tsx`, `src/lib/session.ts`, and
  `src/lib/harness-tools/{auth,route-helpers,inquiry-tools-service}.ts`.
- [BoardUI pinned Skill](https://github.com/BoardUI/boardui/blob/c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89/plugins/boardui/skills/boardui/SKILL.md)
  and [theming reference](https://github.com/BoardUI/boardui/blob/c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89/plugins/boardui/skills/boardui/references/theming.md).
- [TypeScript transports](https://reference.langchain.com/javascript/langchain-react/transports),
  [useStream](https://reference.langchain.com/javascript/langchain-react/use-stream),
  [LangGraph persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence).
- [Official custom-backend example](https://github.com/langchain-ai/streaming-cookbook/tree/main/typescript/react-custom-backend).
  Inspected `package.json` blob `a9d4f81c8828296e04f4653c68b7c26a92ae0abd`
  and `src/server/session.ts` blob `cecd76ddc2712c7bf3a699d426cd9734b89c89ea`
  on 2026-11-30. Example declarations and source are not an installed or verified
  dependency set for Libereal.
