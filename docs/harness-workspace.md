# Libereal business workspace

The workspace is available at `/admin/harness` under the existing authenticated
admin layout. Its four views are Home, Finance, Marketing, and AI & Agents.
Every view has a supervisor conversation entry. The AI view gives conversation
the main workspace, with business agent reports alongside it. One conversation
instance remains mounted when changing views, so drafts and in-flight sends
continue; changing the verified identity/permission scope or thread resets them.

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
