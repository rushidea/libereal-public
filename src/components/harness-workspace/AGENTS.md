# Business workspace implementation baseline

This is a business workspace with a supervisor conversation. Its users need
business status, goals, blockers, decisions and original records.

## Preparation before implementation

- Read the preparation/continuation section in `docs/harness-workspace.md` and
  the official integration entries in `docs/boardui-source-review.md` first.
- For supervisor integration, follow `docs/harness-conversation-contract.md`.
  M0 has an owner-provided Mac readback in the original private handoff; read
  the unpublished monitor/account changes before selecting host auth/routes.
- For each capability, record the current project implementation, compatible
  official SDK/plugin/Skill/tool, actual gap and smallest adaptation. Reuse
  existing Deep Agents/LangGraph mechanisms before writing equivalents.
- Distinguish coding-assistant plugins from tools available to business agents;
  distinguish discovered/read resources from installed, connected and verified
  capabilities. A read-complete inventory is not a completed adoption review.
- Verify the actual Mac runtime and locked versions before changing transport,
  persistence, model configuration or delegation. Keep one authoritative source
  for conversation state and one owner for send/stop/reconcile behavior.

## Presentation

- The user approved the currently running Harness palette on 2026-11-30.
  Preserve it in the new panels, including pale-green table content surfaces.
  Resolve exact colors and hover/selection states from that running theme;
  do not impose white table fills or the superseded blanket white-card target.
  Confirmed light roles: table content `#ECFDF5`, header `#DCFCE7`, hover
  `#D1FAE5`, selected control `#BBF7D0`. Use the host handoff for the complete
  dark-blue mapping; do not spread these values to unrelated surface roles.
- Use the actual BoardUI components in `../boardui`; follow that directory's
  AGENTS and source manifest. Keep its theme, typography, spacing and states.
- `workspace.css` is for layout integration only. Do not reintroduce an
  independent palette, tiny text, decorative slogans or a generic card skin.
- Maintain Home, Finance, Marketing, and AI & Agents, with a universal entry to
  the supervisor. Use real business content and permission-filtered links.
- Preserve readable full monetary values. Adapt columns to container width;
  do not shrink the full app to match a template thumbnail.

## Business and runtime boundaries

- `contracts.ts` and `website-data.ts` own the existing display/validation
  boundary. Unknown, withheld and failed data must not become zero or success.
- Orders remain original business statuses; finance book amounts are not cash
  received; inquiry populations do not establish a conversion funnel; promotion
  enabled status is separate from dates and quote applicability.
- Respect loaded-row scope and API totals. Do not fabricate global pagination,
  company financial totals, attribution or growth comparisons.
- The supervisor transport, roster and decision feed are host-owned. Until real
  adapters exist, keep those resources unavailable. No browser model keys,
  starter model route, one-shot task-as-chat, fake reports or parallel ledger.
- Keep one ConversationPanel mounted across view changes. Reset the entire
  WorkspaceSession only on verified `scopeKey + threadId` changes.
- Preserve IME handling, synchronous send lock, original client message identity,
  unknown-result reconciliation, late-response isolation and permission reset.
- Preserve `businessHref` allowlisting and existing business permission/MFA
  handling. The preview fixture never enters an application route.
- The default inquiry context GET can settle quote expiry and write customer
  notifications. A read-only supervisor must use the fixed
  `/api/internal/harness/inquiries/[id]/context/read-only` route and permitted
  tool subset, with no fallback to the default route. Do not expose the full
  inquiry Worker unchanged.

## Verification and handoff

- Regenerate scoped styles, typecheck, run the focused tests, and lint the host
  and adapted components. Test meaningful interaction risks, not CSS snapshots.
- Report actual visual evidence separately from DOM/type/source checks. Do not
  call an unrendered screen visually verified or a draft PR deployed.
- Maintain the existing documentation and source manifest. Keep one active code
  author; independent agents may read and review without competing edits.
