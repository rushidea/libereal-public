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

## Preparation correction and official integration entries

Follow-up review on **2026-11-29** found an actionable omission in the original
preparation: the official Skill and MCP were already present in the pinned
README, AGENTS and plugin metadata, and those files were marked fully read in
the inventory, but their use was not recorded in the implementation baseline.
Reading coverage alone did not establish that reusable capabilities had been
identified and selected. Do not describe these entries as newly added upstream
or as evidence that a clone was missing.

The local reference is a Git checkout of `https://github.com/BoardUI/boardui.git`
at `c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89` (2026-11-26). A read-only GitHub
default-branch commit check on 2026-11-29 returned the same SHA. The existing
inventory hashes for README, AGENTS, marketplace, plugin manifest, SKILL and
skills.sh match the reference files.

### Entry points every following agent must inspect

Pinned source root:
https://github.com/BoardUI/boardui/tree/c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89

| Resource | Exact entry | Purpose and current use |
| --- | --- | --- |
| Repository guide | `README.md`, `AGENTS.md` | Component-first workflow, source layout, CLI/MCP/Skill setup and design conventions; read |
| Official Skill | `plugins/boardui/skills/boardui/SKILL.md` | Detect, discover, install, compose and verify; read as upstream guidance, not installed into a client in this preparation pass |
| Skill references | Same directory: `references/components.md`, `theming.md`, `patterns.md`, `motion.md` | Exact registry names/examples, semantic tokens, page recipes and interaction timings; part of the pinned reading inventory |
| Plugin discovery | `plugins/boardui/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `skills.sh.json` | Declares the official Skill and stdio MCP; manifest version 2026.11.26 |
| Stdio MCP | [Official MCP docs](https://www.boardui.com/mcp); documented command `npx -y boardui@latest mcp` | Catalog, source/examples/theme reads plus install/init/rules operations; documented, not installed or handshake-tested here |
| HTTP MCP | `https://www.boardui.com/mcp`, documented in [llms.txt](https://www.boardui.com/llms.txt) | Read-only catalog/search/source/examples/theme tools; endpoint documented, not handshake-tested here |
| CLI and registry | [CLI docs](https://www.boardui.com/docs/cli), `https://www.boardui.com/r/registry.json`, `/r/{exact-name}.json` | Discover component names and source/dependencies; add/init can write files and install dependencies |
| Live templates | [AI Chat](https://www.boardui.com/zh-hans/templates/ai-chat), component docs | Public visual and interaction evidence; does not provide private Pro source or prove live model execution |

The public checkout is a generated chat-starter/source export. Its
`package.json` is a Next.js application and does not contain the CLI's `bin` or
the complete MCP server implementation. Repository reading must therefore be
combined with the official documentation. Do not infer current server behavior
only from this application's dependencies or claim that the MCP server was run.

### How to use these resources in Libereal

1. Read this record, the pinned Skill and relevant references, then the actual
   installed component and its provenance in `upstream.json`.
2. For missing resources, inspect the exact official catalog entry and example.
   Prefer read-only discovery. Record the resolved source/package version;
   `@latest` in upstream examples is not a standing upgrade instruction.
3. Reuse existing free primitives and blocks. Preserve the user's no-Pro scope;
   independently compose missing business layouts from available resources.
4. Treat `init`, `add`, `install_components`, `install_rules` and `install_skill`
   as mutations. This host is already initialized and scoped; never blindly
   overwrite its rules, vendor source, theme or dependencies.
5. Keep upstream semantic tokens and typography. Map the user's brand in the
   host integration layer, preserving the original upstream files and scoped
   overlay behavior.
6. Before custom implementation, record: user goal, existing project code,
   upstream resource/version, compatibility, actual gap, adaptation and
   acceptance evidence. If an existing resource is unsuitable, state why.

Status vocabulary must stay precise: **discovered**, **read**, **integrated**,
and **verified in a named environment** are different states. Selected free UI
components are already integrated in the candidate described below. The Skill
and MCP are development resources; their existence does not install capabilities
into the running business agents.

### Public demo evidence from this preparation pass

At a 1363 x 936 desktop viewport, the live AI Chat demo exposed a 260px sidebar
with 24px radius/12px padding, a 410px right pane, and 14px/20px input typography.
Model-menu selection, attachment-menu opening, light/dark switching and right
pane tabs were observed. No message, upload, microphone access or actual model
call was tested. No mobile viewport was captured. These are upstream-demo
observations, not browser acceptance of the Libereal candidate.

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
