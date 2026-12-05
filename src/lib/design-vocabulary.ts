/**
 * TopInspo Design Vocabulary Registry & Runtime Helpers
 * Source: https://www.topinspo.design/vocabulary (105 terms across 7 categories)
 */

export type VocabularyCategory =
  | 'spacing-layout'
  | 'typography'
  | 'color-state'
  | 'shape-surface'
  | 'motion'
  | 'ui-components'
  | 'ai-ui';

export type VocabularyIssue =
  | 'New'
  | 'Cramped'
  | 'No focus'
  | 'Muddy'
  | 'Stiff'
  | 'UI patterns'
  | 'AI UI';

export type VocabularyStatus = 'active' | 'baseline' | 'deferred';

export interface DesignVocabularyEntry {
  id: number;
  slug: string;
  name: string;
  zhName: string;
  category: VocabularyCategory;
  issues: VocabularyIssue[];
  status: VocabularyStatus;
  reference: string;
  enableWhen?: string;
}

export const DESIGN_VOCABULARY: readonly DesignVocabularyEntry[] = [
  // 1. Spacing & Layout (1-10)
  {
    id: 1,
    slug: 'padding',
    name: 'Padding',
    zhName: '内边距',
    category: 'spacing-layout',
    issues: ['Cramped'],
    status: 'baseline',
    reference: 'src/components/ProductCard.tsx, src/components/home/HomeResourceServices.tsx',
  },
  {
    id: 2,
    slug: 'gap',
    name: 'Gap',
    zhName: '间距',
    category: 'spacing-layout',
    issues: ['Cramped'],
    status: 'baseline',
    reference: 'src/app/libereal-tokens.css (--brand-control-gap), Tailwind gap-* grids',
  },
  {
    id: 3,
    slug: 'line-height',
    name: 'Line Height',
    zhName: '行高',
    category: 'spacing-layout',
    issues: ['Cramped'],
    status: 'baseline',
    reference: 'src/app/libereal-tokens.css (--brand-line-height-tight / normal / relaxed)',
  },
  {
    id: 4,
    slug: 'proximity',
    name: 'Proximity',
    zhName: '亲密性分组',
    category: 'spacing-layout',
    issues: ['Cramped', 'No focus'],
    status: 'baseline',
    reference: 'Form layouts, ProductDetailClient & ProductCard label/group rhythm',
  },
  {
    id: 5,
    slug: 'whitespace',
    name: 'Whitespace',
    zhName: '留白节奏',
    category: 'spacing-layout',
    issues: ['Cramped', 'No focus'],
    status: 'baseline',
    reference: 'src/app/(home)/HomeClient.tsx, ProductHighlights, ApplicationScenes',
  },
  {
    id: 6,
    slug: 'divider-vs-space',
    name: 'Divider vs. Space',
    zhName: '留白优于分割线',
    category: 'spacing-layout',
    issues: ['No focus', 'Muddy'],
    status: 'active',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-hairline), CartPopover / Header menus',
  },
  {
    id: 7,
    slug: 'key-value-alignment',
    name: 'Key-Value Alignment',
    zhName: '键值对齐',
    category: 'spacing-layout',
    issues: ['Cramped', 'No focus', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-kv-list / .dv-kv-row)',
    enableWhen: '详情规格元数据或订单信息区改造成双列对齐键值列表时启用',
  },
  {
    id: 8,
    slug: 'bottom-aligned-cta',
    name: 'Bottom-Aligned CTA',
    zhName: '卡片底对齐',
    category: 'spacing-layout',
    issues: ['Cramped', 'No focus'],
    status: 'baseline',
    reference: 'src/components/ProductCard.tsx (mt-auto), src/components/home/ProductHighlights.tsx, src/app/design-vocabulary-reserve.css (.dv-card-bottom-cta)',
  },
  {
    id: 9,
    slug: 'hanging-indent',
    name: 'Hanging Indent',
    zhName: '列表悬挂对齐',
    category: 'spacing-layout',
    issues: ['Cramped', 'No focus'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-hanging-list)',
    enableWhen: '说明列表、条款清单或技术参数条目需要固定左侧符号槽位并齐平折行时启用',
  },
  {
    id: 10,
    slug: 'proportional-inputs',
    name: 'Proportional Inputs',
    zhName: '按内容配框宽',
    category: 'spacing-layout',
    issues: ['New', 'Cramped', 'No focus'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-input-compact-row / .dv-input-short)',
    enableWhen: '地址邮编、区号或短编号字段需要按预期位数配宽并排展示时启用',
  },

  // 2. Typography & Text Formatting (11-22)
  {
    id: 11,
    slug: 'hierarchy',
    name: 'Hierarchy',
    zhName: '信息层级',
    category: 'typography',
    issues: ['No focus'],
    status: 'baseline',
    reference: 'src/lib/ui-surfaces.ts (titleText / text / textSecondary / textQuaternary)',
  },
  {
    id: 12,
    slug: 'font-weight',
    name: 'Font Weight',
    zhName: '字重对比',
    category: 'typography',
    issues: ['Cramped', 'No focus'],
    status: 'baseline',
    reference: 'src/app/libereal-tokens.css (--brand-font-weight-normal / medium / strong / bold)',
  },
  {
    id: 13,
    slug: 'tracking',
    name: 'Tracking',
    zhName: '字间距',
    category: 'typography',
    issues: ['Muddy'],
    status: 'baseline',
    reference: 'tracking-tight on headings, tracking-[0.18em] on eyebrow pills',
  },
  {
    id: 14,
    slug: 'tabular-numbers',
    name: 'Tabular Numbers',
    zhName: '等宽数字',
    category: 'typography',
    issues: ['Muddy'],
    status: 'active',
    reference: 'ProductCard.tsx, ProductListRow.tsx, CartPopover.tsx, MobileCartButton.tsx, AdaptiveHeader.tsx',
  },
  {
    id: 15,
    slug: 'text-balance',
    name: 'Text Balance',
    zhName: '标题均衡换行',
    category: 'typography',
    issues: ['Muddy'],
    status: 'active',
    reference: 'src/app/globals.css (.libereal-heading-balance), HomeSectionHeader.tsx, ApplicationScenes.tsx',
  },
  {
    id: 16,
    slug: 'line-clamp',
    name: 'Line Clamp',
    zhName: '多行截断',
    category: 'typography',
    issues: ['Cramped', 'Muddy'],
    status: 'baseline',
    reference: 'ProductCard.tsx (line-clamp-2), ProductHighlights.tsx',
  },
  {
    id: 17,
    slug: 'baseline-alignment',
    name: 'Baseline Alignment',
    zhName: '基线对齐',
    category: 'typography',
    issues: ['No focus', 'Muddy'],
    status: 'active',
    reference: 'ProductCard.tsx & ProductListRow.tsx price + unit rows (items-baseline)',
  },
  {
    id: 18,
    slug: 'shortcut-hint',
    name: 'Shortcut Hint',
    zhName: '快捷键提示键帽',
    category: 'typography',
    issues: ['No focus', 'Muddy'],
    status: 'deferred',
    reference: 'src/app/globals.css (.libereal-kbd), src/lib/ui-surfaces.ts (uiSurfaces.kbd)',
    enableWhen: '上线命令面板（⌘K）或后台键盘快捷菜单时启用',
  },
  {
    id: 19,
    slug: 'middle-truncation',
    name: 'Middle Truncation',
    zhName: '中间省略截断',
    category: 'typography',
    issues: ['Cramped', 'No focus'],
    status: 'active',
    reference: 'src/lib/design-vocabulary.ts (middleTruncate), Breadcrumb.tsx',
  },
  {
    id: 20,
    slug: 'inline-code',
    name: 'Inline Code',
    zhName: '行内代码',
    category: 'typography',
    issues: ['No focus', 'UI patterns'],
    status: 'active',
    reference: 'src/app/globals.css (.libereal-inline-code), src/lib/ui-surfaces.ts (uiSurfaces.inlineCode), src/app/dev/mail-preview/page.tsx',
  },
  {
    id: 21,
    slug: 'relative-time',
    name: 'Relative Time',
    zhName: '相对时间',
    category: 'typography',
    issues: ['Cramped', 'No focus'],
    status: 'baseline',
    reference: 'src/app/account/notifications/page.tsx, src/lib/design-vocabulary.ts (formatRelativeTime)',
  },
  {
    id: 22,
    slug: 'digit-grouping',
    name: 'Digit Grouping',
    zhName: '长数字分段',
    category: 'typography',
    issues: ['New', 'Cramped', 'Muddy'],
    status: 'deferred',
    reference: 'src/lib/design-vocabulary.ts (groupDigits), src/app/design-vocabulary-reserve.css (.dv-digit-group)',
    enableWhen: '对公银行账号、发票税号或长串流水号展示需要按 4 位分段核对时启用',
  },

  // 3. Color, Contrast & State (23-30)
  {
    id: 23,
    slug: 'accent',
    name: 'Accent',
    zhName: '单一强调色',
    category: 'color-state',
    issues: ['No focus', 'Muddy'],
    status: 'baseline',
    reference: 'src/app/libereal-tokens.css (--brand-color-primary)',
  },
  {
    id: 24,
    slug: 'contrast',
    name: 'Contrast',
    zhName: '对比度',
    category: 'color-state',
    issues: ['Muddy'],
    status: 'active',
    reference: 'Breadcrumb.tsx semantic contrast + ui-surfaces.ts',
  },
  {
    id: 25,
    slug: 'muted-text',
    name: 'Muted Text',
    zhName: '弱化层级文字',
    category: 'color-state',
    issues: ['No focus', 'Muddy'],
    status: 'baseline',
    reference: 'src/lib/ui-surfaces.ts (text / textSecondary / textQuaternary)',
  },
  {
    id: 26,
    slug: 'semantic-color',
    name: 'Semantic Color',
    zhName: '语义状态色',
    category: 'color-state',
    issues: ['No focus'],
    status: 'baseline',
    reference: 'src/lib/ui-surfaces.ts (badgeSuccess / badgeWarning / badgeError / badgeInfo)',
  },
  {
    id: 27,
    slug: 'tint-and-shade',
    name: 'Tint & Shade',
    zhName: '同色系浅底深字',
    category: 'color-state',
    issues: ['No focus', 'Muddy'],
    status: 'baseline',
    reference: 'src/app/globals.css (.libereal-badge-* & .libereal-status-*)',
  },
  {
    id: 28,
    slug: 'disabled-state',
    name: 'Disabled State',
    zhName: '哑光禁用态',
    category: 'color-state',
    issues: ['No focus', 'Muddy'],
    status: 'active',
    reference: 'src/app/globals.css (.libereal-button*:disabled opacity: 1 matte surface), ProductCard.tsx',
  },
  {
    id: 29,
    slug: 'destructive-action',
    name: 'Destructive Action',
    zhName: '危险操作',
    category: 'color-state',
    issues: ['No focus', 'AI UI'],
    status: 'active',
    reference: 'src/components/AdaptiveHeader.tsx (user menu sign-out divider + crimson icon), src/app/design-vocabulary-reserve.css (.dv-destructive-item)',
  },
  {
    id: 30,
    slug: 'status-dot',
    name: 'Status Dot',
    zhName: '状态指示点',
    category: 'color-state',
    issues: ['Muddy', 'No focus'],
    status: 'baseline',
    reference: 'src/app/account/notifications/page.tsx, src/app/admin/orders/page.tsx, src/app/design-vocabulary-reserve.css (.dv-status-dot)',
  },

  // 4. Shape, Surfaces, Elevation & Chrome (31-51)
  {
    id: 31,
    slug: 'border-radius',
    name: 'Border Radius',
    zhName: '克制圆角系统',
    category: 'shape-surface',
    issues: ['Muddy'],
    status: 'baseline',
    reference: 'src/app/libereal-tokens.css (--brand-border-radius-*)',
  },
  {
    id: 32,
    slug: 'concentric-radius',
    name: 'Concentric Radius',
    zhName: '同心圆角',
    category: 'shape-surface',
    issues: ['Muddy'],
    status: 'active',
    reference: 'src/lib/design-vocabulary.ts (concentricRadius), HomeResourceServices.tsx (ColumnShell), design-vocabulary-reserve.css (.dv-concentric-*)',
  },
  {
    id: 33,
    slug: 'nested-cards',
    name: 'Nested Cards',
    zhName: '减少嵌套卡片',
    category: 'shape-surface',
    issues: ['Cramped', 'Muddy'],
    status: 'baseline',
    reference: 'ColumnShell inner panels & Order detail spacing rhythm',
  },
  {
    id: 34,
    slug: 'hairline-border',
    name: 'Hairline Border',
    zhName: '极细分隔边框',
    category: 'shape-surface',
    issues: ['Muddy'],
    status: 'active',
    reference: 'src/app/libereal-tokens.css (--brand-color-hairline), design-vocabulary-reserve.css (.dv-hairline)',
  },
  {
    id: 35,
    slug: 'optical-alignment',
    name: 'Optical Alignment',
    zhName: '视觉微调居中',
    category: 'shape-surface',
    issues: ['Muddy'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-optical-play)',
    enableWhen: '添加视频播放按钮或圆形偏心图标按钮时启用',
  },
  {
    id: 36,
    slug: 'avatar-stack',
    name: 'Avatar Stack',
    zhName: '叠层头像组',
    category: 'shape-surface',
    issues: ['Cramped', 'UI patterns'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-avatar-stack)',
    enableWhen: '课题组/组织成员多头像紧凑展示时启用',
  },
  {
    id: 37,
    slug: 'icon-container',
    name: 'Icon Container',
    zhName: '统一图标衬底容器',
    category: 'shape-surface',
    issues: ['No focus', 'Muddy'],
    status: 'active',
    reference: 'src/app/globals.css (.libereal-icon-tile), HomeResourceServices.tsx, CartPopover.tsx, AdaptiveHeader.tsx',
  },
  {
    id: 38,
    slug: 'badge-counter',
    name: 'Badge Counter',
    zhName: '99+ 自适应计数角标',
    category: 'shape-surface',
    issues: ['Cramped', 'Muddy'],
    status: 'active',
    reference: 'src/lib/design-vocabulary.ts (formatBadgeCount), CartPopover.tsx, MobileCartButton.tsx, AdaptiveHeader.tsx',
  },
  {
    id: 39,
    slug: 'layered-shadow',
    name: 'Layered Shadow',
    zhName: '多层柔和阴影',
    category: 'shape-surface',
    issues: ['Muddy'],
    status: 'active',
    reference: 'src/app/globals.css (--shadow-panel / --shadow-panel-strong / --shadow-toolbar)',
  },
  {
    id: 40,
    slug: 'scrim',
    name: 'Scrim',
    zhName: '弹窗暗幕遮罩',
    category: 'shape-surface',
    issues: ['No focus', 'Muddy'],
    status: 'active',
    reference: 'src/app/globals.css (.libereal-modal-backdrop)',
  },
  {
    id: 41,
    slug: 'edge-fade',
    name: 'Edge Fade',
    zhName: '滚动边缘渐隐',
    category: 'shape-surface',
    issues: ['Cramped', 'Muddy'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-edge-fade-x / .dv-edge-fade-y)',
    enableWhen: '横向筛选标签条或可滚动长表格需要弱化裁剪生硬感时启用',
  },
  {
    id: 42,
    slug: 'tag-overflow',
    name: 'Tag Overflow',
    zhName: '标签折叠 +N',
    category: 'shape-surface',
    issues: ['New', 'Cramped', 'No focus'],
    status: 'deferred',
    reference: 'src/lib/design-vocabulary.ts (partitionTags), src/app/design-vocabulary-reserve.css (.dv-tag-overflow-row)',
    enableWhen: '列表行内多标签需要锁定单行并把超出部分收进 +N 胶囊时启用',
  },
  {
    id: 43,
    slug: 'sticky-header',
    name: 'Sticky Header',
    zhName: '吸顶顶栏滚动分界',
    category: 'shape-surface',
    issues: ['Muddy', 'UI patterns'],
    status: 'active',
    reference: 'src/components/AdaptiveHeader.tsx (data-scrolled), src/app/globals.css',
  },
  {
    id: 44,
    slug: 'floating-bar',
    name: 'Floating Bar',
    zhName: '底部悬浮批量操作条',
    category: 'shape-surface',
    issues: ['Cramped', 'UI patterns'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-floating-bar)',
    enableWhen: '后台订单/商品多选批量操作或比对栏改版时启用',
  },
  {
    id: 45,
    slug: 'aspect-ratio',
    name: 'Aspect Ratio',
    zhName: '画幅比例',
    category: 'shape-surface',
    issues: ['Cramped', 'Muddy'],
    status: 'baseline',
    reference: 'src/components/ProductCard.tsx (aspect-[4/3] object-cover), src/app/updates/page.tsx, src/app/design-vocabulary-reserve.css (.dv-aspect-4-3)',
  },
  {
    id: 46,
    slug: 'segmented-bar',
    name: 'Segmented Bar',
    zhName: '分段占比条',
    category: 'shape-surface',
    issues: ['Cramped', 'No focus'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-segmented-bar)',
    enableWhen: '存储空间、库存分布或预算占比需要单条分段胶囊展示时启用',
  },
  {
    id: 47,
    slug: 'sparkline',
    name: 'Sparkline',
    zhName: '迷你趋势线',
    category: 'shape-surface',
    issues: ['Cramped', 'No focus'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-sparkline)',
    enableWhen: '后台指标卡或价格走势小卡片需要极简无坐标轴趋势线时启用',
  },
  {
    id: 48,
    slug: 'card-stack',
    name: 'Card Stack',
    zhName: '层叠堆叠',
    category: 'shape-surface',
    issues: ['Cramped', 'Muddy'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-card-stack)',
    enableWhen: '多条通知、待办或优惠券需要紧凑前后景深堆叠展示时启用',
  },
  {
    id: 49,
    slug: 'drag-lift',
    name: 'Drag Lift',
    zhName: '拖拽浮起',
    category: 'shape-surface',
    issues: ['Muddy', 'Stiff'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-drag-lift)',
    enableWhen: '拖拽排序列表或看板卡片需要微放大浮起与原位虚线槽时启用',
  },
  {
    id: 50,
    slug: 'sticky-column',
    name: 'Sticky Column',
    zhName: '冻结首列',
    category: 'shape-surface',
    issues: ['No focus', 'UI patterns'],
    status: 'baseline',
    reference: 'src/components/support/CDMarkerTable.tsx, src/app/admin/users/page.tsx, src/app/design-vocabulary-reserve.css (.dv-sticky-col)',
  },
  {
    id: 51,
    slug: 'viewport-flip',
    name: 'Viewport Flip',
    zhName: '浮层贴边翻转',
    category: 'shape-surface',
    issues: ['New', 'Cramped', 'UI patterns'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-viewport-flip)',
    enableWhen: '行内操作菜单或表格末尾下拉框靠近视口边界需要自动向内翻转时启用',
  },

  // 5. Motion & Micro-interactions (52-63)
  {
    id: 52,
    slug: 'easing',
    name: 'Easing',
    zhName: '缓动曲线',
    category: 'motion',
    issues: ['Stiff'],
    status: 'active',
    reference: 'src/app/libereal-tokens.css (--brand-motion-ease-out: cubic-bezier(0.32, 0.72, 0, 1))',
  },
  {
    id: 53,
    slug: 'directional-motion',
    name: 'Directional Motion',
    zhName: '方向感转场动效',
    category: 'motion',
    issues: ['Stiff'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-directional-enter-forward / back)',
    enableWhen: '向导式结账步骤、移动端多级抽屉前进/返回切换时启用',
  },
  {
    id: 54,
    slug: 'spring',
    name: 'Spring',
    zhName: '弹性物理曲线',
    category: 'motion',
    issues: ['Stiff'],
    status: 'deferred',
    reference: 'src/app/libereal-tokens.css (--brand-motion-ease-spring), design-vocabulary-reserve.css (.dv-spring-pill)',
    enableWhen: '开关指示器、滑动分段器等微交互需要轻回弹时启用',
  },
  {
    id: 55,
    slug: 'stagger',
    name: 'Stagger',
    zhName: '错峰入场',
    category: 'motion',
    issues: ['Stiff'],
    status: 'baseline',
    reference: 'src/components/home/Reveal.tsx, src/app/globals.css (.card-enter-stagger)',
  },
  {
    id: 56,
    slug: 'press-state',
    name: 'Press State',
    zhName: '按压微缩反馈',
    category: 'motion',
    issues: ['Stiff'],
    status: 'active',
    reference: 'src/app/globals.css (.libereal-button*:active scale(0.975)), ProductCard.tsx',
  },
  {
    id: 57,
    slug: 'shared-element',
    name: 'Shared Element',
    zhName: '共享元素过渡',
    category: 'motion',
    issues: ['Stiff'],
    status: 'deferred',
    reference: 'View Transitions / layoutId spec noted in docs/design/design-vocabulary.md',
    enableWhen: '列表图到详情图或卡片展开引入 View Transition API 时启用',
  },
  {
    id: 58,
    slug: 'origin-aware-motion',
    name: 'Origin-Aware Motion',
    zhName: '触发源方向弹出动画',
    category: 'motion',
    issues: ['Stiff'],
    status: 'active',
    reference: 'src/app/globals.css (.libereal-popover-enter), CartPopover.tsx, AdaptiveHeader.tsx, HeaderSearchField.tsx',
  },
  {
    id: 59,
    slug: 'hover-reveal',
    name: 'Hover Reveal',
    zhName: '悬停显隐行操作',
    category: 'motion',
    issues: ['Cramped', 'Stiff'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-hover-reveal-row / .dv-hover-reveal-actions)',
    enableWhen: '管理后台密集数据表格或快捷清单行需要隐藏次要操作按钮时启用',
  },
  {
    id: 60,
    slug: 'exit-motion',
    name: 'Exit Motion',
    zhName: '退场动效',
    category: 'motion',
    issues: ['Stiff', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-exit-item)',
    enableWhen: '购物车条目、通知卡片或收藏项增加滑出退场过渡动画时启用',
  },
  {
    id: 61,
    slug: 'scroll-snap',
    name: 'Scroll Snap',
    zhName: '滚动吸附',
    category: 'motion',
    issues: ['Stiff', 'Muddy', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-scroll-snap-x / .dv-scroll-snap-item)',
    enableWhen: '移动端横向商品推荐或场景卡片滑动轨需要居中磁吸时启用',
  },
  {
    id: 62,
    slug: 'number-ticker',
    name: 'Number Ticker',
    zhName: '数字滚动',
    category: 'motion',
    issues: ['Stiff'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-number-ticker)',
    enableWhen: '看板 KPI 统计、购物车总价或积分变动需要数位滚动过渡时启用',
  },
  {
    id: 63,
    slug: 'hold-to-confirm',
    name: 'Hold to Confirm',
    zhName: '长按确认',
    category: 'motion',
    issues: ['Stiff', 'UI patterns'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-hold-confirm)',
    enableWhen: '批量清空或不可逆高危操作需要长按填充进度防误触时启用',
  },

  // 6. UI Components, Controls & Patterns (64-89)
  {
    id: 64,
    slug: 'loading-button',
    name: 'Loading Button',
    zhName: '锁宽加载按钮',
    category: 'ui-components',
    issues: ['Cramped', 'Stiff'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-loading-btn)',
    enableWhen: '登录、下单、支付提交按钮改造成原位无抖动加载态时启用',
  },
  {
    id: 65,
    slug: 'button-hierarchy',
    name: 'Button Hierarchy',
    zhName: '按钮主次层级',
    category: 'ui-components',
    issues: ['No focus'],
    status: 'baseline',
    reference: 'src/lib/ui-surfaces.ts (buttonPrimary / buttonSecondary / buttonGhost)',
  },
  {
    id: 66,
    slug: 'touch-target',
    name: 'Touch Target',
    zhName: '最小可点热区',
    category: 'ui-components',
    issues: ['Cramped', 'UI patterns'],
    status: 'baseline',
    reference: 'src/app/libereal-tokens.css (--brand-control-height: 44px), AdaptiveHeader.tsx',
  },
  {
    id: 67,
    slug: 'empty-state',
    name: 'Empty State',
    zhName: '引导型空状态',
    category: 'ui-components',
    issues: ['UI patterns'],
    status: 'active',
    reference: 'CartPopover.tsx, MobileCartButton.tsx, AdaptiveHeader.tsx',
  },
  {
    id: 68,
    slug: 'inline-validation',
    name: 'Inline Validation',
    zhName: '行内即时校验',
    category: 'ui-components',
    issues: ['UI patterns'],
    status: 'baseline',
    reference: 'src/app/globals.css (.libereal-input-error) & Auth/Checkout forms',
  },
  {
    id: 69,
    slug: 'skeleton',
    name: 'Skeleton',
    zhName: '结构匹配骨架屏',
    category: 'ui-components',
    issues: ['UI patterns'],
    status: 'baseline',
    reference: 'src/app/globals.css (.libereal-skeleton), ProductHighlights.tsx',
  },
  {
    id: 70,
    slug: 'popover-vs-tooltip',
    name: 'Popover vs. Tooltip',
    zhName: '浮层与轻提示分工',
    category: 'ui-components',
    issues: ['UI patterns'],
    status: 'baseline',
    reference: 'CartPopover.tsx, AdaptiveHeader.tsx interactive popovers',
  },
  {
    id: 71,
    slug: 'modal-vs-drawer',
    name: 'Modal vs. Drawer',
    zhName: '弹窗与抽屉分工',
    category: 'ui-components',
    issues: ['UI patterns'],
    status: 'baseline',
    reference: 'Mobile BottomPopup drawer vs. VariantSelectModal / QuickOrderModal',
  },
  {
    id: 72,
    slug: 'tabs-vs-segmented',
    name: 'Tabs vs. Segmented',
    zhName: '页签与分段控件区分',
    category: 'ui-components',
    issues: ['No focus', 'UI patterns'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-segmented)',
    enableWhen: '列表视图切换（卡片/列表、日/周/月统计）需要统一分段控制器时启用',
  },
  {
    id: 73,
    slug: 'switch-vs-checkbox',
    name: 'Switch vs. Checkbox',
    zhName: '即时开关与表单复选区分',
    category: 'ui-components',
    issues: ['UI patterns'],
    status: 'baseline',
    reference: 'Account security settings & Admin forms',
  },
  {
    id: 74,
    slug: 'command-palette',
    name: 'Command Palette',
    zhName: '全局命令面板',
    category: 'ui-components',
    issues: ['UI patterns'],
    status: 'deferred',
    reference: 'docs/design/design-vocabulary.md (Ctrl/Cmd+K palette blueprint)',
    enableWhen: '为科研人员/管理员提供全局快捷跳转（工具、货号、订单）命令面板时启用',
  },
  {
    id: 75,
    slug: 'bento-grid',
    name: 'Bento Grid',
    zhName: '主次比例便当格布局',
    category: 'ui-components',
    issues: ['No focus', 'UI patterns'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-bento-grid)',
    enableWhen: '首页或品牌专场专题页做重点活动/主力线面积分级排版时启用',
  },
  {
    id: 76,
    slug: 'progressive-disclosure',
    name: 'Progressive Disclosure',
    zhName: '渐进式信息展开',
    category: 'ui-components',
    issues: ['Cramped', 'No focus'],
    status: 'baseline',
    reference: 'Product detail secondary specifications & filter accordions',
  },
  {
    id: 77,
    slug: 'combobox',
    name: 'Combobox',
    zhName: '可搜索下拉框',
    category: 'ui-components',
    issues: ['Cramped', 'UI patterns'],
    status: 'baseline',
    reference: 'src/components/HeaderSearchField.tsx (role="combobox" + listbox)',
  },
  {
    id: 78,
    slug: 'input-affix',
    name: 'Input Affix',
    zhName: '输入框固定前后缀',
    category: 'ui-components',
    issues: ['Cramped', 'UI patterns'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-input-affix-group)',
    enableWhen: '询价单/调价单金额与规格数量输入框增加固定 ¥ 或单位后缀槽位时启用',
  },
  {
    id: 79,
    slug: 'split-button',
    name: 'Split Button',
    zhName: '主操作+下拉分段按钮',
    category: 'ui-components',
    issues: ['Cramped', 'No focus', 'UI patterns'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-split-button)',
    enableWhen: '管理后台订单/询价导出（直接导出 + 其他格式菜单）需要折叠动作时启用',
  },
  {
    id: 80,
    slug: 'breadcrumb',
    name: 'Breadcrumb',
    zhName: '语义面包屑导航',
    category: 'ui-components',
    issues: ['No focus', 'UI patterns'],
    status: 'active',
    reference: 'src/components/Breadcrumb.tsx',
  },
  {
    id: 81,
    slug: 'step-indicator',
    name: 'Step Indicator',
    zhName: '步骤条',
    category: 'ui-components',
    issues: ['No focus', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-step-indicator / .dv-step-node)',
    enableWhen: '分步结账、账户安全向导或批量导入流程展示步骤状态条时启用',
  },
  {
    id: 82,
    slug: 'selection-card',
    name: 'Selection Card',
    zhName: '选项卡片',
    category: 'ui-components',
    issues: ['No focus', 'UI patterns', 'AI UI'],
    status: 'baseline',
    reference: 'src/components/VariantSelectModal.tsx, src/app/design-vocabulary-reserve.css (.dv-selection-card)',
  },
  {
    id: 83,
    slug: 'otp-input',
    name: 'OTP Input',
    zhName: '分格验证码',
    category: 'ui-components',
    issues: ['Cramped', 'UI patterns', 'AI UI'],
    status: 'deferred',
    reference: 'src/lib/design-vocabulary.ts (splitOtpDigits), src/app/design-vocabulary-reserve.css (.dv-otp-group)',
    enableWhen: '短信/邮箱六位动态验证码或 MFA 一次性码输入升级为 3+3 分格输入时启用',
  },
  {
    id: 84,
    slug: 'inline-edit',
    name: 'Inline Edit',
    zhName: '就地编辑',
    category: 'ui-components',
    issues: ['Cramped', 'Muddy', 'UI patterns'],
    status: 'baseline',
    reference: 'src/app/account/security/page.tsx, src/app/design-vocabulary-reserve.css (.dv-inline-edit)',
  },
  {
    id: 85,
    slug: 'secret-field',
    name: 'Secret Field',
    zhName: '密钥脱敏框',
    category: 'ui-components',
    issues: ['Muddy', 'UI patterns'],
    status: 'deferred',
    reference: 'src/lib/design-vocabulary.ts (maskSecret), src/app/design-vocabulary-reserve.css (.dv-secret-field)',
    enableWhen: 'API Key、Webhook 密钥或恢复码展示框需要内嵌显隐与复制按钮时启用',
  },
  {
    id: 86,
    slug: 'range-slider',
    name: 'Range Slider',
    zhName: '区间滑块',
    category: 'ui-components',
    issues: ['No focus', 'UI patterns'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-range-slider)',
    enableWhen: '价格区间、波长/分子量范围筛选需要双柄区间滑块时启用',
  },
  {
    id: 87,
    slug: 'dropzone',
    name: 'Dropzone',
    zhName: '文件投放区',
    category: 'ui-components',
    issues: ['Cramped', 'UI patterns'],
    status: 'baseline',
    reference: 'src/app/admin/pricing-adjustments/page.tsx (onDrop), src/app/design-vocabulary-reserve.css (.dv-dropzone)',
  },
  {
    id: 88,
    slug: 'split-pane',
    name: 'Split Pane',
    zhName: '分栏拖拽条',
    category: 'ui-components',
    issues: ['Muddy', 'UI patterns'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-split-pane-handle)',
    enableWhen: '后台双栏对比编辑器或光谱/文献分栏视图需要可拖拽分割条时启用',
  },
  {
    id: 89,
    slug: 'character-counter',
    name: 'Character Counter',
    zhName: '字数限制提示',
    category: 'ui-components',
    issues: ['No focus', 'UI patterns'],
    status: 'deferred',
    reference: 'src/lib/design-vocabulary.ts (getCharLimitState), src/app/design-vocabulary-reserve.css (.dv-char-counter)',
    enableWhen: '评论、询价备注或公告编辑框需要实时余量提示与超限尾字高亮时启用',
  },

  // 7. AI UI Patterns (90-105 — Dormant until storefront/admin AI assistant features are enabled)
  {
    id: 90,
    slug: 'prompt-composer',
    name: 'Prompt Composer',
    zhName: '多模态指令输入栏',
    category: 'ai-ui',
    issues: ['UI patterns', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-prompt-composer)',
    enableWhen: '网站上线 AI 选品/实验顾问对话输入区时启用',
  },
  {
    id: 91,
    slug: 'streaming-text',
    name: 'Streaming Text',
    zhName: '流式逐字输出与光标',
    category: 'ai-ui',
    issues: ['Stiff', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-streaming-caret)',
    enableWhen: '接入 SSE/流式 AI 回答渲染时启用',
  },
  {
    id: 92,
    slug: 'thinking-disclosure',
    name: 'Thinking Disclosure',
    zhName: '折叠推理过程行',
    category: 'ai-ui',
    issues: ['Cramped', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-thinking-disclosure)',
    enableWhen: '展示模型推理耗时与可展开思路摘要时启用',
  },
  {
    id: 93,
    slug: 'citation-pill',
    name: 'Citation Pill',
    zhName: '文内编号引用徽章',
    category: 'ai-ui',
    issues: ['Muddy', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-citation-pill)',
    enableWhen: 'AI 文献或产品资料问答附带编号来源卡时启用',
  },
  {
    id: 94,
    slug: 'slash-command',
    name: 'Slash Command',
    zhName: '斜杠指令快捷菜单',
    category: 'ai-ui',
    issues: ['UI patterns', 'AI UI'],
    status: 'deferred',
    reference: 'docs/design/design-vocabulary.md (Slash menu pattern)',
    enableWhen: '富文本方案编辑或 AI 对话框支持 / 触发动作菜单时启用',
  },
  {
    id: 95,
    slug: 'diff-view',
    name: 'Diff View',
    zhName: 'AI 行内差异对比',
    category: 'ai-ui',
    issues: ['No focus', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-diff-add / .dv-diff-del)',
    enableWhen: '管理后台引入 AI 改写文稿或调价方案审阅对比时启用',
  },
  {
    id: 96,
    slug: 'undo-toast',
    name: 'Undo Toast',
    zhName: '限时撤销提示条',
    category: 'ai-ui',
    issues: ['Stiff', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-undo-toast)',
    enableWhen: '收藏夹/购物车移除或后台轻删除改为即刻生效+5秒撤销条时启用',
  },
  {
    id: 97,
    slug: 'suggested-prompts',
    name: 'Suggested Prompts',
    zhName: '空态引导推荐问题',
    category: 'ai-ui',
    issues: ['UI patterns', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-suggested-chip)',
    enableWhen: 'AI 客服/实验问答空白初始页展示推荐问题卡片时启用',
  },
  {
    id: 98,
    slug: 'tool-call-steps',
    name: 'Tool Call Steps',
    zhName: 'Agent 工具调用步骤条',
    category: 'ai-ui',
    issues: ['UI patterns', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-tool-step)',
    enableWhen: '后台 AI Ops 控制台在客户端展示 Agent 执行步骤状态时启用',
  },
  {
    id: 99,
    slug: 'context-chips',
    name: 'Context Chips',
    zhName: '上下文引用标签条',
    category: 'ai-ui',
    issues: ['Cramped', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-context-chip)',
    enableWhen: 'AI 咨询允许附带已选货号、COA 或实验条件作为结构化标签时启用',
  },
  {
    id: 100,
    slug: 'approval-gate',
    name: 'Approval Gate',
    zhName: '高风险动作审批确认卡',
    category: 'ai-ui',
    issues: ['No focus', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-approval-gate)',
    enableWhen: '后台 Agent 执行外发报价/写库前弹出结构化人工授权确认卡片时启用',
  },
  {
    id: 101,
    slug: 'structured-output',
    name: 'Structured Output',
    zhName: '结构化输出',
    category: 'ai-ui',
    issues: ['No focus', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-structured-card)',
    enableWhen: 'AI 助手返回报价单、实验方案或货号清单需渲染为直接可操作卡片时启用',
  },
  {
    id: 102,
    slug: 'ghost-text',
    name: 'Ghost Text',
    zhName: '幽灵补全',
    category: 'ai-ui',
    issues: ['Cramped', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-ghost-text)',
    enableWhen: 'AI 辅助输入或实验方案续写需要光标后浅灰 Tab 补全提示时启用',
  },
  {
    id: 103,
    slug: 'response-versions',
    name: 'Response Versions',
    zhName: '生成版本切换',
    category: 'ai-ui',
    issues: ['Cramped', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-response-versions)',
    enableWhen: 'AI 回答重新生成后支持原位 2/3 翻页对比旧稿时启用',
  },
  {
    id: 104,
    slug: 'voice-input',
    name: 'Voice Input',
    zhName: '语音输入波形',
    category: 'ai-ui',
    issues: ['Stiff', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-voice-input)',
    enableWhen: 'AI 对话框或移动端检索接入实时声波语音输入条时启用',
  },
  {
    id: 105,
    slug: 'selection-toolbar',
    name: 'Selection Toolbar',
    zhName: '划词操作条',
    category: 'ai-ui',
    issues: ['New', 'Cramped', 'AI UI'],
    status: 'deferred',
    reference: 'src/app/design-vocabulary-reserve.css (.dv-selection-toolbar)',
    enableWhen: '文档或实验方案编辑区划选文字时就近浮出 AI 改写胶囊条时启用',
  },
];

export const DESIGN_VOCABULARY_BY_SLUG: Record<string, DesignVocabularyEntry> = Object.fromEntries(
  DESIGN_VOCABULARY.map((entry) => [entry.slug, entry]),
);

/**
 * Badge Counter (`badge-counter`):
 * Hides zero/negative counts and caps large counts (default `99+`) to prevent pill overflow.
 */
export function formatBadgeCount(count: number, cap = 99): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const whole = Math.floor(count);
  if (whole <= 0) return null;
  return whole > cap ? `${cap}+` : String(whole);
}

/**
 * Middle Truncation (`middle-truncation`):
 * Ellipsizes long IDs/labels in the middle so both start and distinguishing suffix remain legible.
 */
export function middleTruncate(value: string, head = 16, tail = 10): string {
  if (!value) return '';
  const chars = Array.from(value);
  if (chars.length <= head + tail + 1) return value;
  return `${chars.slice(0, head).join('')}…${chars.slice(-tail).join('')}`;
}

/**
 * Concentric Radius (`concentric-radius`):
 * Keeps nested corner gaps visually uniform (`inner = max(min, outer - padding)`).
 */
export function concentricRadius(outerPx: number, paddingPx: number, minPx = 2): number {
  return Math.max(minPx, Math.round(outerPx - paddingPx));
}

/**
 * OTP Input (`otp-input`):
 * Strips non-digit characters and maps into fixed-length single-character cells.
 */
export function splitOtpDigits(value: string, length = 6): string[] {
  const count = Number.isFinite(length) ? Math.max(0, Math.floor(length)) : 6;
  const digits = value.replace(/\D/g, '').slice(0, count);
  return Array.from({ length: count }, (_, idx) => digits[idx] ?? '');
}

/**
 * Relative Time (`relative-time`):
 * Formats recent timestamps into concise human-readable labels.
 */
export function formatRelativeTime(
  dateInput: Date | string | number,
  nowInput: Date | number = Date.now(),
): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const nowMs = nowInput instanceof Date ? nowInput.getTime() : nowInput;
  const diffMs = nowMs - date.getTime();
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return '刚刚';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days <= 30) return `${days} 天前`;
  return date.toISOString().slice(0, 10);
}

/**
 * Secret Field (`secret-field`):
 * Masks middle characters of API keys or tokens while keeping prefix/suffix legible.
 */
export function maskSecret(value: string, head = 4, tail = 4): string {
  if (!value) return '';
  const chars = Array.from(value);
  const headLength = Number.isFinite(head) ? Math.max(0, Math.trunc(head)) : 0;
  const tailLength = Number.isFinite(tail) ? Math.max(0, Math.trunc(tail)) : 0;
  if (chars.length <= headLength + tailLength) return '••••';
  return `${chars.slice(0, headLength).join('')}••••${chars.slice(chars.length - tailLength).join('')}`;
}

/**
 * Character Counter (`character-counter`):
 * Returns current length, remaining budget, and overflow flag.
 */
export function getCharLimitState(
  value: string,
  max: number,
): { length: number; remaining: number; over: boolean } {
  const length = Array.from(value).length;
  const remaining = max - length;
  return { length, remaining, over: remaining < 0 };
}

/**
 * Digit Grouping (`digit-grouping`):
 * Splits long numeric IDs/accounts into readable groups (default 4 chars) separated by spaces.
 */
export function groupDigits(value: string, groupSize = 4): string {
  const clean = value.replace(/\s+/g, '');
  if (!clean) return '';
  const size = Number.isFinite(groupSize) ? Math.max(1, Math.floor(groupSize)) : 4;
  const groups: string[] = [];
  for (let i = 0; i < clean.length; i += size) {
    groups.push(clean.slice(i, i + size));
  }
  return groups.join(' ');
}

/**
 * Tag Overflow (`tag-overflow`):
 * Keeps inline tag rows single-line by returning up to `limit` visible tags and `+N` overflow count.
 */
export function partitionTags<T>(
  items: readonly T[],
  limit = 2,
): { visible: T[]; overflow: T[]; overflowCount: number } {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 2;
  const visible = items.slice(0, safeLimit);
  const overflow = items.slice(safeLimit);
  return { visible, overflow, overflowCount: overflow.length };
}
