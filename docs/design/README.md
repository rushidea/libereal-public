# Libereal UI 与前端设计规范总入口

> **任何 Agent 在修改或新建 `libereal-public`（或 `libereal-private` 前台覆盖层）的任何页面、卡片、专题、搜索、筛选、购物车或后台界面之前，必须先阅读本索引及配套规范，严禁凭经验自由发挥。**

---

## 一、规范体系全景（四份文档 + 一项 Skill）

| 文档 / 资产 | 定位与职责 | 何时必读 |
|---|---|---|
| **[文案写作与文字排版规范](copywriting-and-typography-guidelines.md)** | 对标 Baymard、NN/g、Shopify Polaris / Ant Design、W3C CLREQ 与生命科学电商基准，定义首页 Hero 卖点与规则分层、标题双行节奏、中西文混排、导航防误触与面包屑收拢、重复全局控件禁止等持续更新规范。 | **所有涉及文案、标题、导航与页面信息架构改动必读** |
| **[13 条排版与视觉克制规范](editorial-design-principles.md)** | 定义全站字号阶梯（`11px–28px`）、字重（正文 `400` / 标题 `400–500`，禁用 `600/700`）、禁用斜体、行高与字间距、区块留白、标题均衡换行（`text-wrap: balance`）、去掉多余装饰标签及实拍摄影原则。 | **所有页面与组件必读** |
| **[Libereal 设计词汇手册（105 项）](design-vocabulary.md)** | 整理拥挤（Cramped）、主次不明（No focus）、浑浊（Muddy）、生硬（Stiff）等 7 类 UI 病灶，明确全站已启用组件规范与按需启用的 `.dv-*` 预留原语。 | 做卡片、列表、浮层、表单、表格与微交互时必读 |
| **[科研促销与导购专题设计指引（行业基准对照）](promotion-catalog-guidelines.md)** | 提炼科研试剂电商导购基准页的文案克制、左文右图「黄金二分卡」、纯化专题区、产品重点词搜索、各品类主题词推荐依据及四色收敛规则（已适配 Libereal 品牌绿与日夜双模式）。 | 做促销中心、品牌专场、品类导购、商品聚合卡片或选品抽屉时必读 |
| **[促销专题页信息架构白模草图](wireframes/promotion-hub-wireframe.html)** | 促销专区整页信息架构、筛选区、焦点区与推荐区低保真白模（已脱敏，使用合成占位符）。 | 规划或评审促销专题页整页布局时参考 |
| **[推荐卡片排版方案对比草图（含已采纳方案 C）](wireframes/card-layout-wireframes.html)** | 基线拥挤卡与方案 A / B / C 卡片排版对照草图；方案 C（顶部货号+活动类型条 + 全宽非截断标题 + 可选精简副标题 + 右侧紧凑 92×92 缩略图）已确认为推荐卡标准结构。 | 设计或调整商品/活动推荐卡片排版时参考 |
| **[`libereal-design` Agent Skill](../../.agents/skills/libereal-design/SKILL.md)** | 面向执行 Agent 的可操作检查表与代码级 Tokens / `uiSurfaces` 落点入口。 | 每次触发前端 UI 设计、构建或审计时必读 |

---

## 二、核心工程落点（不要重复造轮子）

1. **色彩与日夜双模式令牌**：[src/app/libereal-tokens.css](../../src/app/libereal-tokens.css)（含 `:root` 浅色与 `html.dark` 暗色令牌；禁止引用未定义变量，如主按钮白字请使用 `--brand-color-primary-text`）。
2. **语义表面契约**：[src/lib/ui-surfaces.ts](../../src/lib/ui-surfaces.ts)（`uiSurfaces.*`，优先复用，不要在业务组件内硬编码孤立的 `slate-*` / `gray-*`）。
3. **全局基础工具类**：[src/app/globals.css](../../src/app/globals.css)（含 `.libereal-heading-balance`、`.libereal-inline-code`、`.libereal-kbd`、`.libereal-icon-tile` 等）。
4. **按需预留原语**：[src/app/design-vocabulary-reserve.css](../../src/app/design-vocabulary-reserve.css) 与 [src/lib/design-vocabulary.ts](../../src/lib/design-vocabulary.ts)（`.dv-*` 无副作用，仅在对应能力上线时取用）。

---

## 三、Agent 接手前自查红线（防跑偏 6 件事）

1. **禁止展示板块内容计数与后台盘点噪声**：全站所有前台页面（含首页、促销、实验方案、分析工具、研究热点、品牌、常见问题等），**严禁**在板块标题旁、副标题、卡片右上角、分类胶囊内（`分类（N）`）、列表上下栏（`当前显示 N 项…`、`目录中有 N 个品牌`）或「查看全部 N 项」按钮中描述该板块有多少条内容，也不展示「全量一览表」等运营后台术语；仅保留分页（`1 / N`）、价格折扣、订单/询价明细与计算参数等功能性数字。
2. **禁止「重文字卡片、无图卡片」**：有商品实拍图时必须采用清晰的图文结构（导购推荐卡优先左文右图 50/50 黄金二分卡，配 `4:3` `object-fit: scale-down` 白底产品图），避免多行货号胶囊堆砌。
3. **禁止盲目排序推荐**：不得让所有推荐项 `priority=0` 按 ID 字母序凑数；必须按品类核心主题词 + 有图有货优先 + 同质去重，后期平滑接入销量/复购权重。
4. **筛选入口服务于买产品**：优先产品重点词汇/常用刚需词快捷搜与类目切换，不用客户不会关心的「优惠方式类型」占主筛选位。
5. **行动焦点收口到单一品牌绿主按钮**：卡片与列表主行动按钮（如「去选购」「加入购物车」）统一使用品牌绿实心主按钮（`--brand-color-primary` / `--brand-color-primary-text`），不把核心操作弱化成灰白次级线框。
6. **数字与移动端刚性底线**：所有价格、数量、折扣、角标必须加 `tabular-nums`；桌面与移动端（`390px`）零横向溢出；所有按钮、输入框、筛选胶囊和可点链接在移动端保证最小 `44px` 触控高度。
