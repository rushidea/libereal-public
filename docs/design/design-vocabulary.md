# Libereal 设计词汇手册（来自 TopInspo Design Vocabulary · 105 项）

来源：<https://www.topinspo.design/vocabulary>

配套核心准则：[设计规范总入口](README.md) · [Libereal 排版与视觉克制 13 条规范](editorial-design-principles.md) · [科研促销与导购专题设计指引](promotion-catalog-guidelines.md)

整理目标：把已验证可落地的细节**直接应用到 Libereal 线上设计系统与高频组件**；把现阶段暂不需要触发的交互模式与 AI UI 模式**以零副作用的按需原语（`.dv-*` / 工具函数）保存在仓库中**，后续随业务上线随时启用。

---

## 一、7 种诊断问题维度（对应原站「Jump to」筛选）

| 问题标签 | 英文原名 | 关注重点 | 典型词条 |
|---|---|---|---|
| **新增条目** | `New` (5) | 近期补充的基础交互细节（2026-12-02 批） | Proportional Inputs、Digit Grouping、Tag Overflow、Viewport Flip、Selection Toolbar |
| **拥挤局促** | `Cramped` (40) | 容器边距、行高、分组间距与按钮收纳 | Padding、Gap、Proportional Inputs、Digit Grouping、Tag Overflow、Viewport Flip |
| **主次不明** | `No focus` (40) | 视觉层级、强调色聚焦、信息减噪 | Hierarchy、Accent、Inline Code、Status Dot、Sticky Column、Tag Overflow |
| **浑浊糊感** | `Muddy` (33) | 对比度、等宽数字、细边框、多层阴影与遮罩 | Tabular Numbers、Digit Grouping、Contrast、Status Dot、Card Stack、Secret Field |
| **生硬机械** | `Stiff` (17) | 缓动曲线、触发源弹出、按压反馈与状态过渡 | Easing、Spring、Stagger、Number Ticker、Hold to Confirm、Voice Input |
| **通用 UI 模式** | `UI patterns` (33) | 导航、表单控件、负载态与布局模式 | Sticky Header、Sticky Column、Viewport Flip、Inline Edit、Secret Field、Dropzone |
| **AI 交互模式** | `AI UI` (23) | 对话、流式输出、推理折叠、审批门与划词条 | Prompt Composer、Streaming Text、Structured Output、Ghost Text、Selection Toolbar |

---

## 二、105 项设计词汇分级落地方案

说明：
- **已立即应用（Active）**：本次已接入全局令牌、表面契约或组件代码。
- **已有基础（Baseline）**：Libereal 原有实现已符合该原则，保持并复用。
- **暂存按需启用（Deferred）**：已沉淀为 [design-vocabulary-reserve.css](../../src/app/design-vocabulary-reserve.css) 中的 `.dv-*` 可选样式类或 [design-vocabulary.ts](../../src/lib/design-vocabulary.ts) 工具原语，待对应产品功能上线时按需开启。

### 1. 间距与排版布局（Spacing & Layout，1–10）

| # | 词汇 | 状态 | Libereal 落点 / 按需启用时机 |
|---:|---|---|---|
| 1 | **Padding**（内边距） | Baseline | 卡片、列表与浮层均保持明确内边距节奏，防止文字贴边。 |
| 2 | **Gap**（间距） | Baseline | `--brand-control-gap` 与 `gap-*` 网格保证相邻项清晰分离。 |
| 3 | **Line Height**（行高） | Baseline | `--brand-line-height` (`1.6`)、`--brand-line-height-relaxed` (`1.7`)、标题 `1.2`。 |
| 4 | **Proximity**（亲密性分组） | Baseline | 表单 label 与输入框贴近、字段组间拉大间距。 |
| 5 | **Whitespace**（留白节奏） | Baseline | 首页各板块、详情区以留白代替堆砌边框盒子。 |
| 6 | **Divider vs. Space**（留白优于分割线） | Active | 已提供 `.dv-hairline`（[design-vocabulary-reserve.css](../../src/app/design-vocabulary-reserve.css)）；浮层内优先用间距分段、仅在边界处用淡线。 |
| 7 | **Key-Value Alignment**（键值对齐） | Deferred | 预留 `.dv-kv-list` / `.dv-kv-row`。**何时启用**：详情规格元数据或订单信息区改造成双列对齐键值列表时启用。 |
| 8 | **Bottom-Aligned CTA**（卡片底对齐） | Baseline | `ProductCard` 与 `ProductHighlights` 已采用 `mt-auto` 将价格与操作按钮固定在卡片底部同一水平线；另预留 `.dv-card-bottom-cta`。 |
| 9 | **Hanging Indent**（列表悬挂对齐） | Deferred | 预留 `.dv-hanging-list`。**何时启用**：说明列表、条款清单或技术参数条目需要固定左侧符号槽位并齐平折行时启用。 |
| 10 | **Proportional Inputs**（按内容配框宽） | Deferred | 预留 `.dv-input-compact-row` / `.dv-input-short`。**何时启用**：地址邮编、区号或短编号字段需要按预期位数配宽并排展示时启用。 |

### 2. 字体与文本排版（Typography & Text Formatting，11–22）

| # | 词汇 | 状态 | Libereal 落点 / 按需启用时机 |
|---:|---|---|---|
| 11 | **Hierarchy**（信息层级） | Baseline | `uiSurfaces` 的 `titleText / text / textSecondary / textQuaternary` 三到四级灰度。 |
| 12 | **Font Weight**（字重对比） | Baseline | 紧凑区域用 `font-medium` 强化主读，不靠盲目放大字号。 |
| 13 | **Tracking**（字间距） | Baseline | 大标题 `tracking-tight`，小标签/eyebrow 使用 `tracking-[0.18em]`。 |
| 14 | **Tabular Numbers**（等宽数字） | Active | 已为 `ProductCard`、`ProductListRow`（含折扣百分比）、`CartPopover`、`MobileCartButton`、`AdaptiveHeader` 消息角标全部补全 `tabular-nums`，防止数字列抖动。 |
| 15 | **Text Balance**（标题均衡换行） | Active | 在 `globals.css` 新增 `.libereal-heading-balance`（`text-wrap: balance`）并接入 `HomeSectionHeader` 与 `ApplicationScenes`，消除单字孤行。 |
| 16 | **Line Clamp**（多行截断） | Baseline | 商品卡片统一 `line-clamp-2` 保持网格齐平。 |
| 17 | **Baseline Alignment**（基线对齐） | Active | `ProductCard` 与 `ProductListRow` 价格与单位（「起」/原价）使用 `items-baseline`，大小字号稳固对齐同一基线。 |
| 18 | **Shortcut Hint**（快捷键提示键帽） | Deferred | 已提供 `.libereal-kbd`（`globals.css` / `uiSurfaces.kbd`）。**何时启用**：上线命令面板（`⌘K`）或后台键盘快捷菜单时启用（普通搜索框不强制塞 `/` 键帽）。 |
| 19 | **Middle Truncation**（中间省略截断） | Active | 新增 `middleTruncate(value, head, tail)`（[design-vocabulary.ts](../../src/lib/design-vocabulary.ts)）并接入 `Breadcrumb`，长商品名/编号优先保头保尾。 |
| 20 | **Inline Code**（行内代码） | Active | 新增 `.libereal-inline-code`（`globals.css`）与 `uiSurfaces.inlineCode`，并在 `dev/mail-preview/page.tsx` 替换零散内联样式，路径与命令以浅灰等宽胶囊突出。 |
| 21 | **Relative Time**（相对时间） | Baseline | 通知列表已使用「刚刚 / 分钟前」相对时间展示，并在 `design-vocabulary.ts` 统一提供 `formatRelativeTime()`。 |
| 22 | **Digit Grouping**（长数字分段） | Deferred | 新增 `groupDigits(value, groupSize)` 与 `.dv-digit-group`。**何时启用**：对公银行账号、发票税号或长串流水号展示需要按 4 位分段核对时启用。 |

### 3. 色彩、对比度与状态（Color, Contrast & State，23–30）

| # | 词汇 | 状态 | Libereal 落点 / 按需启用时机 |
|---:|---|---|---|
| 23 | **Accent**（单一强调色） | Baseline | `--brand-color-primary` 仅用于主购买/提交行动，次要按钮保持中性框线。 |
| 24 | **Contrast**（对比度） | Active | 修正 `Breadcrumb` 原先写死的浅灰 `text-gray-400/300`，改用语义化对比度令牌 `uiSurfaces.textSecondary / titleText` 兼顾日夜间模式。 |
| 25 | **Muted Text**（弱化层级文字） | Baseline | 主文、说明、辅助元数据按阶梯对比度区分。 |
| 26 | **Semantic Color**（语义状态色） | Baseline | 成功绿 / 警示琥珀 / 错误红严格收敛在状态标签与校验态。 |
| 27 | **Tint & Shade**（同色系浅底深字） | Baseline | `.libereal-badge-*` 与 `.libereal-status-*` 均采用浅 tinted 底色 + 深字 + 边框。 |
| 28 | **Disabled State**（哑光禁用态） | Active | 在 `globals.css` 将 `.libereal-button*:disabled` 从 `opacity: 0.72` 改为实底哑光不可点态（`opacity: 1`、去阴影、禁用按压变形），并在 `ProductCard` 同步禁用悬停位移。 |
| 29 | **Destructive Action**（危险操作） | Active | 在 `AdaptiveHeader` 用户菜单「退出登录」上方加入细线隔离并使用克制警示红图文同色（`text-current`）；另预留 `.dv-destructive-divider` / `.dv-destructive-item` 供其余操作菜单复用。 |
| 30 | **Status Dot**（状态指示点） | Baseline | 订单、通知与光谱列表已采用 `6–8px` 语义圆点配中性文字；另预留 `.dv-status-dot`。 |

### 4. 形状、材质与界面层次（Shape, Surfaces, Elevation & Chrome，31–51）

| # | 词汇 | 状态 | Libereal 落点 / 按需启用时机 |
|---:|---|---|---|
| 31 | **Border Radius**（克制圆角系统） | Baseline | `--brand-border-radius`（`8px`/`10px`/`16px`）分层统一。 |
| 32 | **Concentric Radius**（同心圆角） | Active | 新增 `concentricRadius()` 与 `.dv-concentric-outer/inner`；调整 `HomeResourceServices` 的 `ColumnShell` 内外圆角差值，使四角留白均匀一致。 |
| 33 | **Nested Cards**（减少嵌套卡片） | Baseline | 优先平铺分组，避免多层盒中套盒挤压内容。 |
| 34 | **Hairline Border**（极细分隔边框） | Active | 在 `libereal-tokens.css` 新增日夜间 `--brand-color-hairline` 并提供 `.dv-hairline`（Retina 下自动 `0.5px`）。 |
| 35 | **Optical Alignment**（视觉微调居中） | Deferred | 预留 `.dv-optical-play`。**何时启用**：添加视频播放圆钮等不对称图标时开启。 |
| 36 | **Avatar Stack**（叠层头像组） | Deferred | 预留 `.dv-avatar-stack`。**何时启用**：课题组/组织多人头像紧凑展示时启用。 |
| 37 | **Icon Container**（统一图标衬底容器） | Active | 新增 `.libereal-icon-tile`，为图标赋予内嵌细框线（`HomeResourceServices` 服务图标 + 购物车/通知空态衬底）。 |
| 38 | **Badge Counter**（`99+` 自适应计数角标） | Active | 新增 `formatBadgeCount(count, cap)` 并在 `CartPopover`、`MobileCartButton`、`AdaptiveHeader` 统一采用 `min-w` 自适应胶囊角标，彻底避免 3 位数撑破与 `0` 占位。 |
| 39 | **Layered Shadow**（多层柔和阴影） | Active | 在 `globals.css` 将 `--shadow-panel` / `--shadow-panel-strong` / `--shadow-toolbar` 升级为多层柔光 + `1px` 细轮廓阴影。 |
| 40 | **Scrim**（弹窗暗幕遮罩） | Active | 优化 `.libereal-modal-backdrop` 暗幕透明度与微模糊，使焦点锁定更干净。 |
| 41 | **Edge Fade**（滚动边缘渐隐） | Deferred | 预留 `.dv-edge-fade-x` / `.dv-edge-fade-y`。**何时启用**：横向筛选标签条或宽数据表边缘出现硬裁剪时启用。 |
| 42 | **Tag Overflow**（标签折叠 `+N`） | Deferred | 新增 `partitionTags(items, limit)` 与 `.dv-tag-overflow-row` / `.dv-tag-overflow-more`。**何时启用**：列表行内多标签需要锁定单行并把超出部分收进 `+N` 胶囊时启用。 |
| 43 | **Sticky Header**（吸顶顶栏滚动分界） | Active | `AdaptiveHeader` 新增滚动监听 `data-scrolled="true"`，页面向下滚动后自动呈现细分隔底边与柔和下投影。 |
| 44 | **Floating Bar**（底部悬浮批量操作条） | Deferred | 预留 `.dv-floating-bar`。**何时启用**：后台列表多选批量改价/导出或商品对比浮条改版时启用。 |
| 45 | **Aspect Ratio**（画幅比例） | Baseline | `ProductCard`（`aspect-[4/3] object-cover`）与 `updates/page.tsx`（`aspect-[2/1] object-cover`）已统一锁定画幅比例；另预留 `.dv-aspect-4-3` / `.dv-aspect-16-9`。 |
| 46 | **Segmented Bar**（分段占比条） | Deferred | 预留 `.dv-segmented-bar`。**何时启用**：存储空间、库存分布或预算占比需要单条分段胶囊展示时启用。 |
| 47 | **Sparkline**（迷你趋势线） | Deferred | 预留 `.dv-sparkline`。**何时启用**：后台指标卡或价格走势小卡片需要极简无坐标轴趋势线时启用。 |
| 48 | **Card Stack**（层叠堆叠） | Deferred | 预留 `.dv-card-stack`。**何时启用**：多条通知、待办或优惠券需要紧凑前后景深堆叠展示时启用。 |
| 49 | **Drag Lift**（拖拽浮起） | Deferred | 预留 `.dv-drag-lift`。**何时启用**：拖拽排序列表或看板卡片需要微放大浮起与原位虚线槽时启用。 |
| 50 | **Sticky Column**（冻结首列） | Baseline | `CDMarkerTable` 与 `admin/users` 宽表已固定首列（`sticky left-0`）；另预留 `.dv-sticky-col`。 |
| 51 | **Viewport Flip**（浮层贴边翻转） | Deferred | 预留 `.dv-viewport-flip`（`[data-flip-y="top"]` / `[data-flip-x="left"]`）。**何时启用**：行内操作菜单或表格末尾下拉框靠近视口边界需要自动向内翻转时启用。 |

### 5. 动效与微交互（Motion & Micro-interactions，52–63）

| # | 词汇 | 状态 | Libereal 落点 / 按需启用时机 |
|---:|---|---|---|
| 52 | **Easing**（缓动曲线） | Active | 在 `libereal-tokens.css` 将 `--brand-motion-ease-out` 调优为 `cubic-bezier(0.32, 0.72, 0, 1)`，进场轻快、落位平顺。 |
| 53 | **Directional Motion**（方向感转场动效） | Deferred | 预留 `.dv-directional-enter-forward` / `.dv-directional-enter-back`。**何时启用**：多步向导页或移动端二级面板前进/返回切换时启用。 |
| 54 | **Spring**（弹性物理曲线） | Deferred | 令牌 `--brand-motion-ease-spring` + `.dv-spring-pill` 已入库。**何时启用**：需要物理微过冲回弹的切换滑块/胶囊指示器时启用。 |
| 55 | **Stagger**（错峰入场） | Baseline | 首页 `Reveal.tsx` 与 `.card-enter-stagger`（尊重 `prefers-reduced-motion`）。 |
| 56 | **Press State**（按压微缩反馈） | Active | 按钮按压态升级为 `scale(0.975)`（禁用态与 `reduced-motion` 自动屏蔽），覆盖通用按钮与 `ProductCard` 操作按钮。 |
| 57 | **Shared Element**（共享元素过渡） | Deferred | 设计规格记录于本文档。**何时启用**：商品卡片点击大图无缝放大进入详情页（引入 View Transitions）时启用。 |
| 58 | **Origin-Aware Motion**（触发源方向弹出动画） | Active | 新增 `.libereal-popover-enter`（从触发源边角微缩展开），应用于购物车弹窗、通知面板、用户菜单与搜索建议列表。 |
| 59 | **Hover Reveal**（悬停显隐行操作） | Deferred | 预留 `.dv-hover-reveal-row` / `.dv-hover-reveal-actions`（触摸屏自动常显）。**何时启用**：后台紧凑表格行折叠次要操作时启用。 |
| 60 | **Exit Motion**（退场动效） | Deferred | 预留 `.dv-exit-item`（尊重 `prefers-reduced-motion`）。**何时启用**：购物车条目、通知卡片或收藏项增加滑出退场过渡动画时启用。 |
| 61 | **Scroll Snap**（滚动吸附） | Deferred | 预留 `.dv-scroll-snap-x` / `.dv-scroll-snap-item`。**何时启用**：移动端横向商品推荐或场景卡片滑动轨需要居中磁吸时启用。 |
| 62 | **Number Ticker**（数字滚动） | Deferred | 预留 `.dv-number-ticker`。**何时启用**：看板 KPI 统计、购物车总价或积分变动需要数位滚动过渡时启用。 |
| 63 | **Hold to Confirm**（长按确认） | Deferred | 预留 `.dv-hold-confirm`。**何时启用**：批量清空或不可逆高危操作需要长按填充进度防误触时启用。 |

### 6. UI 组件与交互模式（UI Components & Patterns，64–89）

| # | 词汇 | 状态 | Libereal 落点 / 按需启用时机 |
|---:|---|---|---|
| 64 | **Loading Button**（锁宽加载按钮） | Deferred | 预留 `.dv-loading-btn`（Grid 叠层占位防宽度跳动）。**何时启用**：改造登录/结账/询价提交按钮时启用。 |
| 65 | **Button Hierarchy**（按钮主次层级） | Baseline | `buttonPrimary` → `buttonSecondary` → `buttonGhost` 主次明确。 |
| 66 | **Touch Target**（最小可点热区） | Baseline | 控件最小高度 `44px`（`--brand-control-height`），移动端弹窗按钮均为 `44×44px`。 |
| 67 | **Empty State**（引导型空状态） | Active | 升级 `CartPopover`、`MobileCartButton` 与通知下拉为空状态：图标衬底 + 一句话说明 + 直接操作入口。 |
| 68 | **Inline Validation**（行内即时校验） | Baseline | `.libereal-input-error` 与表单字段内嵌报错已就绪。 |
| 69 | **Skeleton**（结构匹配骨架屏） | Baseline | `.libereal-skeleton` + `ProductHighlights` 结构骨架已就绪。 |
| 70 | **Popover vs. Tooltip**（浮层与轻提示分工） | Baseline | 可交互控件（购物车、用户菜单）统一走保持打开的 Popover。 |
| 71 | **Modal vs. Drawer**（弹窗与抽屉分工） | Baseline | 移动端选用底部抽屉 `BottomPopup`，核心确认/规格选择使用居中 Modal。 |
| 72 | **Tabs vs. Segmented**（页签与分段控件区分） | Deferred | 预留 `.dv-segmented`。**何时启用**：产品视图切换或后台图表时间维度切换时启用。 |
| 73 | **Switch vs. Checkbox**（开关与复选框区分） | Baseline | 即时生效配置使用开关，跟随保存表单的选项使用复选框。 |
| 74 | **Command Palette**（全局命令面板） | Deferred | 规格已定义。**何时启用**：桌面端上线 `⌘K / Ctrl+K` 全站直达工具、品牌与订单的命令面板时启用。 |
| 75 | **Bento Grid**（便当格权重布局） | Deferred | 预留 `.dv-bento-grid`。**何时启用**：首页促销或品牌馆改版需要按重要度分配不等大栅格时启用。 |
| 76 | **Progressive Disclosure**（渐进式信息展开） | Baseline | 产品详情长技术参数与高级筛选折叠展示。 |
| 77 | **Combobox**（可搜索下拉框） | Baseline | `HeaderSearchField` 已实现 `role="combobox"` + 键盘上下选中。 |
| 78 | **Input Affix**（输入框固定前后缀） | Deferred | 预留 `.dv-input-affix-group` / `.dv-input-affix-slot`。**何时启用**：调价/询价金额（`¥`）与浓度单位输入框定型升级时启用。 |
| 79 | **Split Button**（主操作+下拉分段按钮） | Deferred | 预留 `.dv-split-button`。**何时启用**：后台订单批量导出或快捷操作衍生变体时启用。 |
| 80 | **Breadcrumb**（语义面包屑导航） | Active | 升级 `Breadcrumb.tsx` 为 `<nav aria-label="面包屑导航"><ol>` 结构，移动端不再隐藏，支持高对比度、图标分隔与长标题中间省略。 |
| 81 | **Step Indicator**（步骤条） | Deferred | 预留 `.dv-step-indicator` / `.dv-step-rail` / `.dv-step-node`（done/current/upcoming 三态）。**何时启用**：分步结账、账户安全向导或批量导入流程展示步骤状态条时启用。 |
| 82 | **Selection Card**（选项卡片） | Baseline | `VariantSelectModal` 已采用整卡可点热区 + 浅强调底选中态与清晰描边；另预留 `.dv-selection-card`。 |
| 83 | **OTP Input**（分格验证码） | Deferred | 新增 `splitOtpDigits(value, length)` 与 `.dv-otp-group` / `.dv-otp-cluster` / `.dv-otp-cell`（3+3 分格）。**何时启用**：短信/邮箱六位动态验证码或 MFA 一次性码输入升级为分格输入时启用。 |
| 84 | **Inline Edit**（就地编辑） | Baseline | `account/security` 通行密钥名称支持原位轻聚焦编辑；另预留 `.dv-inline-edit`。 |
| 85 | **Secret Field**（密钥脱敏框） | Deferred | 新增 `maskSecret(value, head, tail)` 与 `.dv-secret-field`。**何时启用**：API Key、Webhook 密钥或恢复码展示框需要内嵌显隐与复制按钮时启用。 |
| 86 | **Range Slider**（区间滑块） | Deferred | 预留 `.dv-range-slider`。**何时启用**：价格区间、波长/分子量范围筛选需要双柄区间滑块时启用。 |
| 87 | **Dropzone**（文件投放区） | Baseline | `admin/pricing-adjustments` 已实现拖拽投放上传；另预留 `.dv-dropzone`。 |
| 88 | **Split Pane**（分栏拖拽条） | Deferred | 预留 `.dv-split-pane-handle`。**何时启用**：后台双栏对比编辑器或光谱/文献分栏视图需要可拖拽分割条时启用。 |
| 89 | **Character Counter**（字数限制提示） | Deferred | 新增 `getCharLimitState(value, max)` 与 `.dv-char-counter`。**何时启用**：评论、询价备注或公告编辑框需要实时余量提示与超限尾字高亮时启用。 |

### 7. AI 界面专项模式（AI UI Patterns，90–105 — 全量暂存，按需启用）

> 注：网站当前生产前台故意保持零 AI Ops / 零 AI 聊天外壳；以下 16 项均以 `.dv-*` 样式原语保存在 [design-vocabulary-reserve.css](../../src/app/design-vocabulary-reserve.css) 中，待后续开放实验助手、AI 文献问答或后台 Agent 审阅工作台时直接取用。

| # | 词汇 | 状态 | 预留类名 / 何时启用 |
|---:|---|---|---|
| 90 | **Prompt Composer**（多模态指令输入栏） | Deferred | `.dv-prompt-composer` —— 开放对话式 AI 选型输入框时启用 |
| 91 | **Streaming Text**（流式逐字输出与光标） | Deferred | `.dv-streaming-caret` —— 接入流式回答输出动画时启用 |
| 92 | **Thinking Disclosure**（折叠推理过程行） | Deferred | `.dv-thinking-disclosure` —— 展示可折叠推理耗时与过程时启用 |
| 93 | **Citation Pill**（文内编号引用徽章） | Deferred | `.dv-citation-pill` —— 文献/产品答案需标注编号出处卡片时启用 |
| 94 | **Slash Command**（斜杠指令快捷菜单） | Deferred | 编辑/对话中输入 `/` 呼出总结、翻译、比对动作菜单时启用 |
| 95 | **Diff View**（AI 行内差异对比） | Deferred | `.dv-diff-add` / `.dv-diff-del` —— 后台文案改写与调价建议对比确认时启用 |
| 96 | **Undo Toast**（限时撤销提示条） | Deferred | `.dv-undo-toast` —— 非破坏性移除操作改用即刻生效+5秒撤销时启用 |
| 97 | **Suggested Prompts**（空态引导推荐问题） | Deferred | `.dv-suggested-chip` —— AI 助理初始空白屏展示一键示例提问时启用 |
| 98 | **Tool Call Steps**（Agent 工具调用步骤条） | Deferred | `.dv-tool-step` —— 后台 AI Ops 控制台在客户端展示 Agent 执行步骤状态时启用 |
| 99 | **Context Chips**（上下文引用标签条） | Deferred | `.dv-context-chip` —— 将已选货号、COA、实验体系转为可移除标签时启用 |
| 100 | **Approval Gate**（高风险动作审批确认卡） | Deferred | `.dv-approval-gate` —— Agent 外发报价/写库前展示明确范围与 Reject/Approve 确认时启用 |
| 101 | **Structured Output**（结构化输出） | Deferred | `.dv-structured-card` —— AI 助手返回报价单、实验方案或货号清单需渲染为直接可操作卡片时启用 |
| 102 | **Ghost Text**（幽灵补全） | Deferred | `.dv-ghost-text` —— AI 辅助输入或实验方案续写需要光标后浅灰 Tab 补全提示时启用 |
| 103 | **Response Versions**（生成版本切换） | Deferred | `.dv-response-versions` —— AI 回答重新生成后支持原位 2/3 翻页对比旧稿时启用 |
| 104 | **Voice Input**（语音输入波形） | Deferred | `.dv-voice-input` —— AI 对话框或移动端检索接入实时声波语音输入条时启用 |
| 105 | **Selection Toolbar**（划词操作条） | Deferred | `.dv-selection-toolbar` —— 文档或实验方案编辑区划选文字时就近浮出 AI 改写胶囊条时启用 |
