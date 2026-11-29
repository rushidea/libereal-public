# BoardUI source review and integration baseline

Reviewed on 2026-11-29, before the second UI implementation. Source:
[BoardUI c87984b6](https://github.com/BoardUI/boardui/tree/c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89).

## Complete reading scope

The fixed repository contains **207 tracked files**: **189 text files, 36,158
lines**, plus **18 binary image resources**. Every text file was read in full;
directory enumeration and import scans were not counted as reading. Images were
inventoried separately. See [the full inventory](boardui-source-inventory.json)
for paths, sizes, hashes and image dimensions.

| Reading partition | Text files | Lines |
| --- | ---: | ---: |
| Root configuration, instructions, theme, typography, foundations, hooks, utilities and public SVGs | 28 | 3,707 |
| All base components, including TokenInput and date/input controls | 71 | 13,965 |
| All app routes and application components except docs/landing | 49 | 11,254 |
| Docs, landing resources, plugin/catalog and editor integration instructions | 41 | 7,232 |
| Total | 189 | 36,158 |

Reading/review was divided among root and three read-only reviewers. Root was
the only code author. The implementation started after the reading partitions
reported complete coverage with no omissions.

## What the free project already provides

The source contains a coherent design system: semantic light/dark colors,
composite typography, control dimensions, shadows, keyboard interaction,
navigation, chart cards, tables, overlays, chat components and internal scroll
fades. The free dashboard and chat framing preserve the main geometry shown in
the official templates. The first candidate discarded too much of this system
when it replaced the source recipes with independent small-font CSS.

The new candidate uses these source-backed recipes:

| Work area | Actual source resources | Host adaptation |
| --- | --- | --- |
| Shell | AppShell, DashboardSidebar, Breadcrumb, Avatar, SearchField | 12px frame, 16px gap, 260/60px floating rail, maximum 1300px content; real account and business navigation |
| Overview | Plain StatCards, RevenueChartCard, Table/DataTable | 132px metric cards, 344px trend card, real orders and decision records; no invented growth |
| Finance | Plain StatCards, OrdersChartCard bar recipe, DataTable | Receivable book amount, overdue records, server aging buckets and reconciliation attention |
| Marketing | StatCards, Select, SearchField, DataTable, Button | Inquiry/customer counts, configured promotions, real operational links; no unsupported funnel/ROAS |
| AI and agents | AgentChat framing, AgentComposer, AgentThinking, ComposerLoader | Main supervisor conversation, business team reports, existing host state machine and business references |
| Shared details | React Aria, Tooltip, Drawer/Modal, Skeleton, ScrollFade, original cx | Scoped overlays, keyboard focus, loading states, original control sizing and scroll treatment |

The source uses 14/20 body text, 13/18 dense text, 12/16 captions, 24/34 page
titles, 36px medium buttons and 16px card radii. These values are preserved;
the dashboard is not made dense by shrinking the whole UI or its text.

## Resources deliberately not used as business functionality

- `DataTableExample` contains fixed customers and fake editing actions. Its real
  table/controller structure is adapted into a generic host-data component.
- FileUpload's timer and random progress, Profile's local “Saved” state,
  NotificationCenter's local read state, and MeetingScheduler's static time
  slots do not constitute confirmed business operations.
- The starter model route, AI SDK/provider setup, default/demo transports and
  localStorage chat history are not imported. The Mac remains the runtime owner.
- Docs previews intentionally scale/crop templates and auto-play controls.
  Those wrappers are not production layout patterns.
- WebGL landing rays, BoardUI branding, demo human avatars and paid template
  artwork are not Libereal business resources. Business agents use initials.
- The complete TokenInput family is read and available for later work, but is
  not imported into this iteration. Its file-level Apache-2.0/Vercel notices
  would need to travel with it if selected later.

## Compatibility corrections made during integration

1. Isolate theme, reset and utilities from the existing storefront, including
   React Aria portal contents. Preserve both ancestor dark mode and local scope.
2. Preserve the upstream 16px dimensional basis even though the host has an
   18px root. Convert generated declaration lengths, not the whole site's font.
3. Keep original unlayered mobile input sizing over utility text classes.
4. Namespace animation/property registrations and keep the composer's inline
   animation name aligned with the generated CSS.
5. Map overlays to the site's overlay layer without trapping them in a parent
   stacking context.
6. Let KPI columns depend on actual container width. Keep full currency values
   and original type size; do not scale down templates or truncate amounts.
7. Add cell focus rings, real point tooltips for touch/keyboard, short aging axis
   labels with full details, and the upstream ScrollFade treatment.

## Ongoing implementation rules

Read `src/components/harness-workspace/AGENTS.md` and
`src/components/boardui/AGENTS.md` before further edits. The file-level source
manifest is `src/components/boardui/upstream.json`; raw theme files remain
unchanged and scoped CSS is reproducibly generated. New work must extend this
system rather than restart an independent visual layer.

This source review and the automated checks are not a screenshot review. No
claim of browser-verified visual fidelity, mobile layout or deployment is made.
