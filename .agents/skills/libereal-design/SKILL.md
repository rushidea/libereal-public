---
name: libereal-design
description: Libereal storefront & admin UI design system skill based on the 13 Editorial Restraint Principles and the 105-term Design Vocabulary. Use whenever designing, building, auditing, or refactoring pages, components, forms, tables, modals, or micro-interactions in libereal-public.
---

# Libereal UI Design Skill

A practical, engineering-ready design skill combining **13 Editorial Typography & Visual Restraint Rules** with **105 TopInspo Design Vocabulary** primitives in `libereal-public`.

## When to Use

- Building or polishing storefront pages, product cards, detail pages, search, cart/checkout, or account/admin UIs.
- Auditing an existing UI for visual clutter, weak hierarchy, muddy contrast, cramped spacing, or stiff motion.
- Translating vague visual feedback ("looks cheap", "too cramped", "hard to scan") into exact CSS tokens, `uiSurfaces` classes, or `.dv-*` reserve primitives.

## Core Guardrails

1. **Reuse existing tokens & surfaces first**:
   - Tokens: `src/app/libereal-tokens.css` (light mode `:root` and slate-blue dark mode `html.dark`).
   - Surface contract: `src/lib/ui-surfaces.ts` (`uiSurfaces.*`) — prefer semantic tokens over raw `gray-*` / `slate-*` colors.
   - Global utilities: `src/app/globals.css` (`.libereal-inline-code`, `.libereal-kbd`, `.libereal-icon-tile`, `.libereal-heading-balance`, `.libereal-popover-enter`).
2. **Dormant reserve primitives stay opt-in**:
   - `src/app/design-vocabulary-reserve.css` provides zero-side-effect `.dv-*` classes for deferred patterns. Only apply them when the corresponding feature is needed.
3. **Production storefront stays AI-free**:
   - Keep AI UI patterns (`90–105`, e.g., `Prompt Composer`, `Streaming Text`, `Structured Output`, `Selection Toolbar`) strictly dormant in `design-vocabulary-reserve.css` unless building an explicit authorized AI workbench.

---

## Part 1: 13 Editorial Typography & Visual Restraint Rules

Reference: `docs/design/editorial-design-principles.md` · `docs/design/copywriting-and-typography-guidelines.md`

1. **Small, unified type scale**: No oversized `text-5xl`/`text-6xl`. Use fixed token steps: Display `28px`/`24px` (`--type-display`), Section `22px`/`20px` (`--type-section`), Card Title `16px` / compact `13px`, Body `14px`, Card Body `13px`, Meta `12px`, Card Meta `11px`, Button `13px`, Card Button `12px`.
2. **Card titles < Section titles**: Section headings `20–22px`, scene cards `17–18px`, resource cards `16px`, product cards `13px`.
3. **Body `400`, Headings `400` or `500`**: Never use `font-semibold`/`font-bold` on storefront headings or cards.
4. **Upright headings, no italics**: Keep `h1–h6` and inner `em`/`i` at `font-style: normal`.
5. **Text inside cards is `1px` smaller**: Outside `14px`/`12px` → inside `13px`/`11px`.
6. **Button text is `1px` smaller than surrounding text**: `13px` global buttons, `12px` card buttons.
7. **Tighter tracking for larger sizes**: Display `-0.03em`, Section `-0.02em`, Card Title `-0.01em`, Body `0`.
8. **Tighter leading for headings**: Display `1.15`, Section `1.2`, Card Title `1.25–1.3`, Body `1.55–1.6`.
9. **Generous breathing room between sections**: `py-12 sm:py-16` between major homepage bands.
10. **Balanced multi-line headings**: Apply `text-wrap: balance` (`.libereal-heading-balance`) to prevent 1–2 word orphan lines.
11. **Strip decorative pills, badges, inventory counts, and redundant buttons**: Never display section/card/tab/filter inventory-count copy (`N 篇指南`, `N 个开源/免费工具`, `N 项站内在线工具`, `当前显示 N 项…`, `N 个品牌`, `N 个问题`, `分类 (N)`, `查看全部 N 项`). Keep only functional numeric/status cues (pagination `1 / N`, prices/savings, hazardous warning, cart/order/inquiry item counts, unread badges, and single-protocol technical specs).
12. **One sans-serif family across body & headings**: Use `--brand-font-family`; reserve `--brand-font-family-code` strictly for technical tokens (`.libereal-inline-code`, `.libereal-kbd`, catalog numbers).
13. **Real, clean photography**: No muddy colored gradient washes over photos; use at most a subtle neutral bottom scrim for white text contrast.

---

## Part 2: 7 Diagnostic Dimensions ("Feel → Exact Term → Fix")

When an interface feels off, diagnose it by symptom and pick the exact term from `src/lib/design-vocabulary.ts`:

| Symptom | Check These Terms | Concrete Fix |
|---|---|---|
| **Cramped** | `padding`, `gap`, `line-height`, `proximity`, `key-value-alignment`, `bottom-aligned-cta`, `proportional-inputs`, `tag-overflow` | Increase section/card rhythm; align card CTAs with `mt-auto`; size short inputs to expected length; cap inline tags to `+N` (`partitionTags`). |
| **No focus** | `hierarchy`, `accent`, `divider-vs-space`, `button-hierarchy`, `inline-code`, `destructive-action`, `status-dot`, `sticky-column` | One primary CTA per region; replace noisy dividers with whitespace; isolate destructive actions below a hairline divider; replace loud status pills with `6px` `Status Dot`. |
| **Muddy** | `contrast`, `tabular-numbers`, `digit-grouping`, `hairline-border`, `concentric-radius`, `layered-shadow`, `scrim`, `aspect-ratio` | Enforce `tabular-nums` on prices/counts; group long digits (`groupDigits`); use `concentricRadius(outer, pad)` for nested corners; lock image frames with `aspect-[4/3] object-cover`. |
| **Stiff** | `easing`, `press-state`, `origin-aware-motion`, `stagger`, `exit-motion`, `scroll-snap`, `number-ticker`, `hold-to-confirm` | Use `--brand-motion-ease-out` (`cubic-bezier(0.32, 0.72, 0, 1)`); `scale(0.975)` on active buttons; `Origin-Aware` popovers; always honor `prefers-reduced-motion`. |
| **UI patterns** | `sticky-header`, `empty-state`, `breadcrumb`, `selection-card`, `otp-input`, `inline-edit`, `secret-field`, `dropzone`, `viewport-flip` | Use semantic `<nav><ol>` breadcrumbs with `middleTruncate`; split 6-digit OTPs (`splitOtpDigits`); mask secrets (`maskSecret`); flip menus near viewport edges (`.dv-viewport-flip`). |
| **AI UI** *(dormant)* | `prompt-composer`, `streaming-text`, `thinking-disclosure`, `citation-pill`, `approval-gate`, `structured-output`, `selection-toolbar` | Keep out of production storefront; build against `.dv-*` primitives only when an authorized AI workbench is active. |

---

## Part 3: Reusable Runtime Helpers (`@/lib/design-vocabulary`)

- `formatBadgeCount(count, cap = 99)` — hides `<= 0`, caps at `99+`.
- `middleTruncate(value, head = 16, tail = 10)` — preserves prefix and suffix of long IDs/titles.
- `concentricRadius(outerPx, paddingPx, minPx = 2)` — keeps nested corner gaps uniform.
- `splitOtpDigits(value, length = 6)` — normalizes OTP input into fixed-length single-char cells.
- `formatRelativeTime(dateInput, nowInput)` — formats `刚刚` / `X 分钟前` / `X 小时前` / `X 天前` / `YYYY-MM-DD`.
- `maskSecret(value, head = 4, tail = 4)` — masks middle of tokens/keys with `••••`.
- `getCharLimitState(value, max)` — returns `{ length, remaining, over }`.
- `groupDigits(value, groupSize = 4)` — groups long numeric IDs/accounts into 4-char blocks.
- `partitionTags(items, limit = 2)` — splits tags into `{ visible, overflow, overflowCount }`.

---

## Part 3: Promotion & Catalog Merchandising Guidelines

Canonical Index: `docs/design/README.md` · Full Spec: `docs/design/promotion-catalog-guidelines.md`

When building or auditing promotion hubs, brand specials, or scientific catalog browsing UIs:
1. **Buyer-First Copy (Zero Inventory-Count Copy & Admin Noise)**: Never display inventory counts on any storefront section, card, category pill, list header/footer, or CTA (`N 项生效活动 · M 款商品`, `N 篇指南`, `N 个工具`, `当前显示 N 项…`, `分类（N）`, `查看全部 N 项`), nor redundant table headers (`全量一览表`). Use short pure-noun tabs without count suffixes, keep promo cards capped at 4 layers (SKU/theme, 2-line title, 1-line benefit, offer highlight + CTA), and unify drawer-opening CTAs (`去选购`) / cart actions (`加入购物车`) with `--brand-color-primary` + `--brand-color-primary-text`.
2. **Product-Keyword Search Over Offer-Type Filters**: Do not make users filter by abstract promo mechanics; surface clickable high-frequency product keyword pills (`离心管`, `培养基`, `PCR Mix`, `血清`, `基质胶`, `吸头`, `滤器`) aligned with the active category tab.
3. **50/50 Left-Copy / Right-Packshot Card Geometry**: Pair left text (~50%) with a clean `4:3` `object-fit: scale-down` white-ground product image container (~50%), anchored by red savings text (`--status-error-text` / `#C40003`) + solid brand-green CTA at the bottom. Keep single-offer sections (e.g. `热门产品 + 1元多得一件`) strictly pure, and drive `热门活动推荐` with per-category core theme coverage + image/stock priority (never flat `priority=0` UUID sorting).
4. **Catalog Toolbar Content-First Restraint**: Keep product cards and the facet sidebar as the primary visual focus on `/products/catalog`. Never repeat L1/L2/L3 subcategory pill walls, category/sub chips, or visible duplicate category headings right below dropdown breadcrumbs (keep an `sr-only` `<h1>` for SEO/a11y). Merge desktop breadcrumbs and view/sort controls onto one frameless row, and keep mobile `筛选 + 列表|卡片 + 排序` on a single compact `34px` row (using pseudo-element touch-target expansion so mobile touch area stays accessible without vertical bloat) that wraps cleanly via `ml-auto shrink-0` + `flex-wrap` when squeezed; wrap responsive-hidden buttons in an outer `lg:hidden` container so unlayered `.libereal-*` classes cannot override Tailwind v4 utilities.
5. **Switchable List / Card View Mode on Every Promotion Page**: Every new or updated promotion campaign page must provide a real interactive `列表 | 卡片` segmented toggle (`role="group"`, `aria-pressed`, `--brand-color-primary` active state, `>=44px` mobile touch target) — never a hardcoded read-only indicator. Reuse `ProductListGroup` (`density="promotion"`) for list mode so mobile buyers (`390px`, zero horizontal overflow) can quickly scan SKU, spec, price, and add-to-cart controls. Keep initial mode deterministic (`totalProductCount > cardProductLimit ? 'list' : 'grid'`) to avoid SSR/hydration mismatch.

---

## Part 4: Pre-Ship Verification Checklist

Before wrapping up any UI change in `libereal-public`:
1. Confirm zero storefront inventory-count copy was added (no `共 N 项` / `当前显示 N 个` / `分类 (N)` / `查看全部 N 项` on sections, cards, tabs, or CTAs).
2. Confirm day (`:root`) and night (`html.dark`) readability using `uiSurfaces` / CSS variables.
3. Confirm `tabular-nums` on dynamic numbers, `44px` minimum touch targets on mobile controls, and `prefers-reduced-motion` support on animations.
4. Run:
   - `npx vitest run src/test/design-vocabulary.test.ts` (use `--environment node` if running inside sandbox)
   - `npm run typecheck`
   - `npx eslint <changed files>`
