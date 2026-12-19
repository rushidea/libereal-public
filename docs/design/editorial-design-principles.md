# Libereal 排版与视觉克制 13 条规范

制定日期：2026-11-26

配套参考：[设计规范总入口](README.md) · [Libereal 设计词汇手册（TopInspo 105 项）](design-vocabulary.md) · [科研促销与导购专题设计指引](promotion-catalog-guidelines.md)

本规范确立 Libereal 站点在字号尺度、字重、字形、间距、留白、元素精简与影像呈现上的统一标准，确保全站阅读安静、秩序清晰、卡片层级分明。

---

## 13 条核心准则与工程映射

| # | 设计准则 | 工程执行标准 | 主要落点 |
|---:|---|---|---|
| 1 | **使用小而统一的字号体系** | 收敛全站标题与正文阶梯，杜绝 `text-5xl` / `text-6xl` 等过度放大字号；统一走固定像素尺度令牌（Display `28px` / 移动端 `24px`、Section `22px` / 移动端 `20px`、Card Title `16px–18px` / 紧凑卡片 `13px`、Body `14px`、Card Body `13px`、Meta `12px`、Card Meta `11px`、Button `13px`、Card Button `12px`）。 | [libereal-tokens.css](../../src/app/libereal-tokens.css)、[globals.css](../../src/app/globals.css) |
| 2 | **让卡片标题比区块标题小** | 区块标题保持 `20px–22px`（主轮播 `24px–28px`）；场景大卡标题降至 `17px–18px`，资源栏目卡片标题降至 `16px`，列表/商品卡标题降至 `13px`。卡片标题严格小于所属区块标题。 | [HomeSectionHeader.tsx](../../src/components/home/HomeSectionHeader.tsx)、[ApplicationScenes.tsx](../../src/components/home/ApplicationScenes.tsx)、[HomeResourceServices.tsx](../../src/components/home/HomeResourceServices.tsx)、[ProductHighlights.tsx](../../src/components/home/ProductHighlights.tsx)、[ProductCard.tsx](../../src/components/ProductCard.tsx) |
| 3 | **正文用 400，标题用 400 或 500** | `body` 默认 `font-weight: 400`；全站 `h1–h6` 默认 `font-weight: 500`（正文与注释 `400`，标题使用 `font-normal` `400` 或 `font-medium` `500`），移除首页、产品卡与研究专题标题上的 `font-semibold` (`600`) 和 `font-bold` (`700`)。 | [globals.css](../../src/app/globals.css)、首页与商品卡片组件 |
| 4 | **标题用正体，不要用斜体** | 全局 `h1, h2, h3, h4, h5, h6` 及其内部的 `em`、`i` 强制 `font-style: normal`；同时移除计算器等界面中的斜体提示文字。 | [globals.css](../../src/app/globals.css)、[BufferCalculator.tsx](../../src/components/calculators/BufferCalculator.tsx) |
| 5 | **卡片内的文字比卡片外同类文字小 1 px** | 卡片外正文 `14px` / 辅助 `12px`，卡片内正文 `13px` / 辅助 `11px`；让卡片内容密度更高而不显臃肿。 | [libereal-tokens.css](../../src/app/libereal-tokens.css)、[ApplicationScenes.tsx](../../src/components/home/ApplicationScenes.tsx)、[HomeResourceServices.tsx](../../src/components/home/HomeResourceServices.tsx)、[ProductCard.tsx](../../src/components/ProductCard.tsx)、[HomeCampaignHero.tsx](../../src/components/home/HomeCampaignHero.tsx) |
| 6 | **按钮文字比周围文字小 1 px** | 全局常规按钮（`.libereal-button*` / `.libereal-primary-button` / `.libereal-link-button`）使用 `--type-button`（`13px`，较 `14px` 正文小 `1px`）；卡片内按钮（加入购物车、对比、收藏、查看详情）使用 `--type-card-button`（`12px`，较 `13px` 卡片正文小 `1px`）。 | [globals.css](../../src/app/globals.css)、[ProductCard.tsx](../../src/components/ProductCard.tsx)、[ProductListRow.tsx](../../src/components/ProductListRow.tsx)、[HomeSectionHeader.tsx](../../src/components/home/HomeSectionHeader.tsx) |
| 7 | **字号越大，字间距越小** | Display 标题（`24–28px`）使用 `-0.03em`；区块标题（`20–22px`）使用 `-0.02em`；卡片标题（`15–18px`）使用 `-0.01em`；正文（`13–14px`）保持默认字间距 `0`。 | [libereal-tokens.css](../../src/app/libereal-tokens.css)、首页与专题页标题 |
| 8 | **大标题使用紧凑的行距** | Display 标题 `line-height: 1.15`；区块标题 `1.2`；卡片标题 `1.25–1.3`；正文保持舒适行距 `1.55–1.6`。 | [libereal-tokens.css](../../src/app/libereal-tokens.css)、首页与专题页标题 |
| 9 | **区块之间留出留白** | 首页主内容区块统一加大纵向呼吸空间至 `py-12 sm:py-16`（活动轮播区顶部留白 `mt-10 sm:mt-14`），消除模块彼此紧贴的拥挤感。 | [HomeClient.tsx](../../src/app/%28home%29/HomeClient.tsx)、[ApplicationScenes.tsx](../../src/components/home/ApplicationScenes.tsx)、[HomeResourceServices.tsx](../../src/components/home/HomeResourceServices.tsx)、[ProductHighlights.tsx](../../src/components/home/ProductHighlights.tsx) |
| 10 | **平衡多行标题的布局，最后一行不要只剩一两个词** | 全局对 `h1, h2, h3, h4, h5, h6` 启用 `text-wrap: balance;` 并保留 `.libereal-heading-balance` 语义工具类，防止多行中英文标题在最后一行出现单字或两字孤行。 | [globals.css](../../src/app/globals.css)、[ui-surfaces.ts](../../src/lib/ui-surfaces.ts) |
| 11 | **去掉装饰性标签、徽章和数量炫耀文案** | 1) 区块标题不再包在圆角边框胶囊内，也不展示「共 N 篇指南 / N 个开源工具 / N 项活动 / N 款商品 / N 个品牌 / N 个问题」等板块库存计数；2) 首页「查看更多」与卡片底部链接改为干净的纯文字箭头链接（禁用「查看全部 N 项」），去掉冗余圆框按钮与底部重复按钮；3) 去除场景卡片上的角标胶囊、圆圈箭头按钮与 3 枚底部标签、筛选胶囊上的计数后缀（`分类（N）`），以及各类列表页「当前显示 N 项」提示栏；4) 保留必需的功能状态与操作数字（分页 `1 / N`、价格折扣、购物车/订单/询价明细、计算器输入、单篇步骤数、未读红点）。 | [HomeSectionHeader.tsx](../../src/components/home/HomeSectionHeader.tsx)、[ApplicationScenes.tsx](../../src/components/home/ApplicationScenes.tsx)、[HomeResourceServices.tsx](../../src/components/home/HomeResourceServices.tsx)、[PublicToolsDirectory.tsx](../../src/components/scenes/PublicToolsDirectory.tsx)、[ProductHighlights.tsx](../../src/components/home/ProductHighlights.tsx)、[ProductCard.tsx](../../src/components/ProductCard.tsx)、[ProductListRow.tsx](../../src/components/ProductListRow.tsx)、[ResearchLifeMosaic.tsx](../../src/components/home/ResearchLifeMosaic.tsx) |
| 12 | **正文用一种无衬线字体，所有标题只用同一个字体家族** | 全站正文与 `h1–h6` 标题全部统一绑定 `--brand-font-family`（`Aptos, system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif`）；清除研究热点板块内 25 处 `font-serif` 混用。 | [libereal-tokens.css](../../src/app/libereal-tokens.css)、[globals.css](../../src/app/globals.css)、`src/app/research/trends/**`、[ResearchTrendsExplorer.tsx](../../src/components/research/ResearchTrendsExplorer.tsx) |
| 13 | **最好用真实、优质的照片** | 图片区域取消生硬的彩色渐变染色蒙版（如 `SCENE_CARD_ACCENTS`）与遮挡主体的悬浮角标，改为通透自然的摄影展示（仅底部叠加轻度中性暗色渐变保障白字对比度）；后续品牌轮播、应用与场景、产品详情图持续优先替换为实拍高清科研实验与产品照片，不使用粗糙插画或模糊缩略图。 | [ApplicationScenes.tsx](../../src/components/home/ApplicationScenes.tsx)、[ResearchLifeMosaic.tsx](../../src/components/home/ResearchLifeMosaic.tsx)、[ProductHighlights.tsx](../../src/components/home/ProductHighlights.tsx)、[ProductCard.tsx](../../src/components/ProductCard.tsx) |

---

## 二、字号尺度与字间距速查（Token 对照）

| 层级 | CSS 令牌 | 字号（桌面 / 移动） | 行距 | 字间距 | 字重 |
|---|---|---|---|---|---|
| 页面 / 主视觉大标题 | `--type-display` / `--type-display-mobile` | `28px` / `24px` | `1.15` | `-0.03em` | `500` |
| 区块标题 | `--type-section` / `--type-section-mobile` | `22px` / `20px` | `1.2` | `-0.02em` | `500` |
| 卡片标题（大卡片） | `--type-card-title` | `16px–18px` | `1.25–1.3` | `-0.01em` | `500` |
| 卡片标题（紧凑列表/商品卡） | `--type-card-title-compact` | `13px` | `1.35–1.4` | `0` | `500` |
| 常规正文（卡片外） | `--type-body` | `14px` | `1.6` | `0` | `400` |
| 卡片正文 | `--type-card-body` | `13px` | `1.55` | `0` | `400` |
| 按钮文字 | `--type-button` | `13px` | `1.2` | `0` | `500` |
| 卡片内按钮文字 | `--type-card-button` | `12px` | `1.2` | `0` | `500` |
| 辅助信息（卡外 / 卡内） | `--type-meta` / `--type-card-meta` | `12px` / `11px` | `1.4` | `0` | `400` |

---

## 三、板块内容数量文案禁区（禁止盘点计数 vs 保留功能数字）

前台页面服务于科研选型与快速采购，不需要在版头或卡片上炫耀「我们收录了多少条内容」。各页面、板块、卡片与筛选器须严格区分以下两类数字：

| 类别 | 明确做法 | 典型示例 |
|---|---|---|
| **禁止的盘点/计数文案** | 一律删去，直接呈现标题、简要用途或列表内容 | `45 篇指南`、`99 个开源/免费工具`、`4 项站内在线工具`、`共 96 项活动 · 422 款商品`、`当前显示 N 项活动/工具/实验方案/研究方向`、`目录中有 N 个品牌`、`N 个问题`、`N 项`（分组头部）、分类胶囊 `全部（12）` / `分子生物（8）`、`查看全部 N 项`、`研究类别 15 / 研究方向 43 / 参考来源 822`、`六大实验板块` |
| **保留的功能/业务数字** | 对齐 `tabular-nums`，服务当前操作或技术判断 | 轮播分页指示 `1 / 12`、价格/立省金额/第 2 件 `¥1`、单货号可选活动展开数、购物车/订单/询价单与快速下单已解析明细数量、未读消息角标、计算器输入参数与单篇实验方案的步骤/组分用量 |

> [!IMPORTANT]
> 无筛选结果时仍保留空状态提示（如「没有符合条件的活动」）与「重置筛选 / 清除筛选 / 查看全部工具」操作按钮；仅去掉「当前显示 N 项……」与按钮中的 `{count}` 计数。
