export type SiteUpdate = {
  id: string;
  date: string;
  title: string;
  description: string;
  links: { label: string; href: string }[];
};

// Dates describe repository milestones, not independently verified launch dates.
// Evidence (legacy): 4bd7afd8, b1083022, f698c0d0, b508b00b, f980d1a4.
// Evidence (libereal-public): PR #3, #12, #14–#16, #18, #27–#34, #44, #51, #61–#65, #67, #69, #71,
// #74, #78, #83, #91, #93–#95, #98, #103, #104, #108, #113–#116, #120–#123, #125, #127, #128,
// #130–#133, #136–#139, #142, #145, #147, #149, #152, #154, #155, #157, #160–#164, #169–#175,
// #183, #189, #191, #194, #197, #198, #200, #201, #203–#205, #207, #210, #214, #216, #217,
// #220, #221, #225, #228–#232, #238, #240–#244, #246, #247,
// plus 2026-12-14 staging preview branches (feat/home-hero-and-brand-promo-alignment, codex/dynamic-product-filters-20261212).
export const siteUpdates: SiteUpdate[] = [
  {
    id: 'kyc-pdp-reference-and-support-upgrade',
    date: '2026-12-31',
    title: '科研证件认证、商品参考图规范与站内客服升级',
    description:
      '上线科研证件现场实拍认证与会员危化品合规查阅，统一商品详情页产品参考图与实验验证图说明，站内客服支持关联商品与订单摘要。',
    links: [
      { label: '前往个人中心', href: '/account' },
      { label: '联系在线客服', href: '/support' },
    ],
  },
  {
    id: 'research-tools-calculators-and-spectra-upgrade',
    date: '2026-12-29',
    title: '科研计算工具扩容与荧光光谱查看器升级',
    description:
      '新增 14 款移动端实验计算器并支持自定义排序，优化 CD 分子范围筛选与荧光光谱多染料比对体验，独立整理公共生信分析工具导航。',
    links: [
      { label: '使用科研计算工具', href: '/research-tools/calculators' },
      { label: '打开荧光光谱查看器', href: '/research-tools/spectra' },
      { label: '查询 CD 分子', href: '/research-tools/cd-markers' },
    ],
  },
  {
    id: 'cart-invoice-and-inquiry-upgrade',
    date: '2026-12-28',
    title: '购物车即时核价、开票抬头管理与批量询价升级',
    description:
      '升级购物车即时算价与缺货提示，新增常用开票抬头保存、下单明细确认与物流轨迹查询，优化询价单与批量粘贴货号去重体验。',
    links: [
      { label: '打开购物车', href: '/cart' },
      { label: '提交在线询价', href: '/inquiry' },
    ],
  },
  {
    id: 'academic-support-journals-and-trends-upgrade',
    date: '2026-12-27',
    title: '学术支持整合、期刊论文速递上线与研究热点扩容',
    description:
      '整合学术支持总览并上线 20 本长三角高校生物医药英文期刊速递与论文摘要，研究热点扩充至 48 篇中文学术综述并配专属插画。',
    links: [
      { label: '浏览学术支持中心', href: '/academic-support' },
      { label: '查看期刊论文速递', href: '/academic-support/journals' },
      { label: '阅读研究热点综述', href: '/research/trends' },
    ],
  },
  {
    id: 'search-dual-pdp-and-compare-upgrade',
    date: '2026-12-24',
    title: '商品检索、双模详情页与品牌对比选型升级',
    description:
      '升级自然语言分词、拼写纠错与上下标兼容检索，重构抗体与耗材双模详情页、停产替换提示、产品对比及品牌页，并新增微生物学分类。',
    links: [
      { label: '检索产品目录', href: '/products/catalog' },
      { label: '对比产品参数', href: '/compare' },
      { label: '查看品牌中心', href: '/brands' },
    ],
  },
  {
    id: 'protocols-buffers-and-scenes-upgrade',
    date: '2026-12-20',
    title: '标准实验方法、缓冲液库与 20 大科研场景升级',
    description:
      '标准实验方法扩充至 130 项方案与 72 项缓冲液配方并支持洁净打印，20 大科研应用场景新增关联试剂选型、换货号与一键加购。',
    links: [
      { label: '查阅标准实验方法', href: '/protocols' },
      { label: '浏览科研应用场景', href: '/scenes' },
    ],
  },
  {
    id: 'pdp-filters-and-brand-center-upgrade',
    date: '2026-12-14',
    title: '商品详情页、动态筛选与品牌中心升级',
    description:
      '重构了商品详情页参数与参考文档展示，新增按品类动态筛选与纯度筛选，升级品牌中心布局及日夜自适应活动视觉。',
    links: [
      { label: '按筛选条件浏览目录', href: '/products/catalog' },
      { label: '查看品牌中心', href: '/brands' },
    ],
  },
  {
    id: 'promotion-hub-launch',
    date: '2026-12-10',
    title: '品牌优惠活动中心上线',
    description:
      '上线品牌优惠活动中心，支持按领域与品牌筛选活动产品，优化了换购搭配与登录验证体验。',
    links: [
      { label: '进入优惠活动中心', href: '/promotions' },
      { label: '浏览产品中心', href: '/products' },
    ],
  },
  {
    id: 'cart-pricing-and-ui-refresh',
    date: '2026-12-06',
    title: '购物车自动核价与全站界面改版',
    description:
      '升级了购物车自动组合核价与活动分组展示，并优化了全站导航、应用场景与个人中心的界面及交互体验。',
    links: [
      { label: '打开购物车', href: '/cart' },
      { label: '浏览应用场景', href: '/scenes' },
    ],
  },
  {
    id: 'discoveries-lab-articles-batch',
    date: '2026-11-27',
    title: '「发现」栏目上线首批 21 篇实验室科普文章',
    description:
      '集中上线 21 篇实验室科普与实操文章，涵盖试剂保存、细胞培养、实验排错及安全管理等主题，并支持归档查阅。',
    links: [
      { label: '浏览实验室科普文章', href: '/discoveries' },
      { label: '查看全部文章归档', href: '/discoveries/articles' },
    ],
  },
  {
    id: 'inquiry-quote-and-checkout-upgrade',
    date: '2026-10-22',
    title: '询价、支付与下单体验升级',
    description:
      '优化了登录体验、询价与报价流程、组合支付、优惠券、下单流程及在线客服体验。',
    links: [
      { label: '提交在线询价', href: '/inquiry' },
      { label: '查看采购帮助', href: '/help' },
    ],
  },
  {
    id: 'product-categories-and-brand-discovery',
    date: '2026-10-05',
    title: '产品分类选型页与品牌入口升级',
    description:
      '新增按实验需求组织的产品分类选型页，完善了重点品牌入口、别名检索及商品规格展示。',
    links: [
      { label: '按实验分类浏览产品', href: '/products/categories' },
      { label: '查看品牌目录', href: '/brands' },
    ],
  },
  {
    id: 'research-evidence-more',
    date: '2026-09-06',
    title: '学术支持「研究热点」持续扩容',
    description:
      '补充冷冻电镜、蛋白设计、神经与衰老图谱、感染免疫及转化医学等 23 个研究专题，按时间线追踪前沿进展。',
    links: [{ label: '继续浏览研究热点', href: '/research/trends' }],
  },
  {
    id: 'research-evidence',
    date: '2026-08-30',
    title: '学术支持「研究热点」栏目上线',
    description:
      '上线「研究热点」栏目，首批覆盖 AI 生物分子、单细胞与空间多组学、类器官及肿瘤免疫等 20 个方向，按时间线整理文献与方法。',
    links: [{ label: '浏览生命科学研究热点', href: '/research/trends' }],
  },
  {
    id: 'discoveries',
    date: '2026-07-20',
    title: '「发现」科研阅读栏目上线',
    description: '上线独立的科研阅读版块，汇集实验室科普、实操经验与科研日常。',
    links: [{ label: '阅读实验室科普文章', href: '/discoveries' }],
  },
  {
    id: 'protocols',
    date: '2026-04-24',
    title: '标准实验方法（Standard Protocol）上线',
    description:
      '上线超过 30 种常用实验方法，覆盖 Western blot、ELISA 与细胞培养等操作步骤及注意事项。',
    links: [{ label: '查阅标准实验方案', href: '/protocols' }],
  },
  {
    id: 'experiment-faq',
    date: '2026-04-15',
    title: '应用与场景及实验问答上线',
    description:
      '按常用实验场景整理选型清单与常见问题排查，覆盖 ELISA、Western blot、细胞培养、流式与免疫组化。',
    links: [
      { label: '查看实验问题与解答', href: '/faq' },
      { label: '试剂采购帮助', href: '/help' },
    ],
  },
  {
    id: 'product-inquiry',
    date: '2026-04-14',
    title: 'LIBEREAL 生物试剂商城上线',
    description: '生物试剂商城正式上线，提供产品目录查询、规格资料浏览、购物车及在线询价服务。',
    links: [{ label: '查询生物试剂与实验耗材', href: '/products/catalog' }],
  },
];
