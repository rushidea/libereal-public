import { productCategories } from './categories';
import { brandPageHref, getBrandDisplayName } from './brands';
import { researchTrendNavigation } from './research-trends-navigation';
import { scenesNavGroups } from './scenes-navigation';
import { PROTOCOL_DISCIPLINE_GROUPS } from './protocol-taxonomy';
import { BUFFER_CATEGORY_ORDER } from './buffer-categories';
import { CALCULATOR_NAV_GROUPS, type CalculatorNavGroupId } from './calculator-navigation';
import { experimentFaqCategories } from './experiment-faqs';
import { DISCOVERY_JOURNALS } from './discoveries';
import { getUniquePublicTools, groupPublicTools, type ToolGroupId } from '@/lib/public-tools';

export type SiteNavigationAction = 'quick-order';

export type SiteNavigationIcon =
  | 'archive'
  | 'atom'
  | 'book-open'
  | 'boxes'
  | 'chart'
  | 'circle-dot'
  | 'code'
  | 'crop'
  | 'database'
  | 'dna'
  | 'eye'
  | 'flask'
  | 'git-branch'
  | 'grid'
  | 'image'
  | 'library'
  | 'microscope'
  | 'network'
  | 'quote'
  | 'scan-line'
  | 'scan-search'
  | 'scatter-chart'
  | 'scissors'
  | 'shield-check'
  | 'table';

export type SiteNavigationLink = {
  id: string;
  label: string;
  href?: string;
  action?: SiteNavigationAction;
  icon?: SiteNavigationIcon;
  iconUrl?: string;
  children?: SiteNavigationLink[];
};

export type SiteNavigationGroup = {
  id: string;
  label: string;
  links: SiteNavigationLink[];
};

export type SiteNavigationId =
  | 'products'
  | 'research-tools'
  | 'resources'
  | 'academic-support'
  | 'about';

export type SiteNavigationItem = {
  id: SiteNavigationId;
  label: string;
  href: string;
  groups: SiteNavigationGroup[];
  footerLinks: SiteNavigationLink[];
};

const productCategoryLinks: SiteNavigationLink[] = productCategories.map((category) => ({
  id: `category-${category.name}`,
  label: category.name,
  href: `/products/catalog?cat=${encodeURIComponent(category.name)}`,
  children: category.sub.map((subCategory) => ({
    id: `category-${category.name}-${subCategory.name}`,
    label: subCategory.name,
    href: `/products/catalog?cat=${encodeURIComponent(category.name)}&sub=${encodeURIComponent(subCategory.name)}`,
    children: subCategory.child?.map((child) => ({
      id: `category-${category.name}-${subCategory.name}-${child}`,
      label: child,
      href: `/products/catalog?cat=${encodeURIComponent(category.name)}&sub=${encodeURIComponent(subCategory.name)}&type=${encodeURIComponent(child)}`,
    })),
  })),
}));

const researchTrendLink: SiteNavigationLink = {
  id: 'research-trends',
  label: '研究热点',
  href: '/research/trends',
  children: researchTrendNavigation.map((group) => ({
    id: group.id,
    label: group.label,
    children: group.sections.map((section) => ({
      id: section.id,
      label: section.label,
      children: section.topics.map((topic) => ({
        id: topic.id,
        label: topic.label,
        href: topic.href,
      })),
    })),
  })),
};

const productFooterLinks: SiteNavigationLink[] = [
  { id: 'product-brands', label: '品牌中心', href: '/brands' },
  { id: 'product-catalog', label: '产品目录', href: '/products' },
  { id: 'product-promotions', label: '促销产品', href: '/promotions' },
  { id: 'product-quick-order', label: '快速订购', href: '/products/catalog', action: 'quick-order' },
];

const productBrandLinks: SiteNavigationLink[] = [
  { id: 'brand-overview', label: '全部品牌', href: '/brands' },
  { id: 'brand-abcepta', label: getBrandDisplayName('Abcepta'), href: brandPageHref('Abcepta') },
  { id: 'brand-biosharp', label: getBrandDisplayName('Biosharp'), href: brandPageHref('Biosharp') },
  { id: 'brand-cst', label: getBrandDisplayName('CST'), href: brandPageHref('CST') },
  { id: 'brand-abcam', label: getBrandDisplayName('Abcam'), href: brandPageHref('Abcam') },
  { id: 'brand-sigma', label: getBrandDisplayName('Sigma-Aldrich'), href: brandPageHref('Sigma-Aldrich') },
  { id: 'brand-thermo-fisher', label: getBrandDisplayName('Thermo Fisher'), href: brandPageHref('Thermo Fisher') },
  { id: 'brand-labselect', label: getBrandDisplayName('Labselect'), href: brandPageHref('Labselect') },
  { id: 'brand-xianzhi', label: '贤至生物', href: brandPageHref('贤至生物') },
];

const productPromotionLinks: SiteNavigationLink[] = [];

const PUBLIC_TOOL_GROUP_FALLBACK_ICON: Record<ToolGroupId | 'other', SiteNavigationIcon> = {
  'antibody-immune': 'shield-check',
  'cell-flow': 'network',
  'imaging-spatial': 'image',
  'sequence-editing': 'dna',
  'structure-ai': 'atom',
  'proteomics-data': 'database',
  'research-utilities': 'code',
  other: 'code',
};

const publicToolCategoryLinks: SiteNavigationLink[] = groupPublicTools(getUniquePublicTools()).map((group) => ({
  id: `public-group-${group.id}`,
  label: group.title,
  children: group.items.map((tool, index) => ({
    id: `public-tool-${group.id}-${index}`,
    label: tool.label,
    href: tool.href,
    iconUrl: tool.iconUrl,
    icon: PUBLIC_TOOL_GROUP_FALLBACK_ICON[group.id] ?? 'code',
  })),
}));

const CALCULATOR_GROUP_ICON: Record<CalculatorNavGroupId, SiteNavigationIcon> = {
  solution: 'flask',
  molecular: 'dna',
  protein: 'atom',
  cell: 'microscope',
  bench: 'table',
};

const calculatorCategoryLinks: SiteNavigationLink[] = CALCULATOR_NAV_GROUPS.map((group) => ({
  id: `calc-group-${group.id}`,
  label: group.label,
  children: group.items.map((item) => ({
    id: `calc-tool-${item.type}`,
    label: item.name,
    href: item.href,
    icon: CALCULATOR_GROUP_ICON[group.id],
  })),
}));

const researchToolLinks: SiteNavigationLink[] = [
  {
    id: 'calculators',
    label: '计算工具',
    href: '/research-tools/calculators',
    children: calculatorCategoryLinks,
  },
  {
    id: 'spectra',
    label: '荧光光谱',
    href: '/research-tools/spectra',
  },
  {
    id: 'cd-markers',
    label: 'CD 分子',
    href: '/research-tools/cd-markers',
  },
  {
    id: 'public-tools',
    label: '公共工具与分析软件',
    href: '/public-tools',
    children: publicToolCategoryLinks,
  },
];

const sceneResourceLinks: SiteNavigationLink[] = scenesNavGroups.flatMap((group) =>
  group.links.map((link) => ({
    id: `scene-${link.slug}`,
    label: link.label,
    href: `/scenes/${link.slug}`,
  })),
);

const protocolGroupLinks: SiteNavigationLink[] = PROTOCOL_DISCIPLINE_GROUPS.map((group) => ({
  id: `protocol-group-${group.id}`,
  label: group.label,
  href: `/protocols?group=${encodeURIComponent(group.id)}`,
  children: group.categories.map((category) => ({
    id: `protocol-category-${group.id}-${category}`,
    label: category,
    href: `/protocols?group=${encodeURIComponent(group.id)}&category=${encodeURIComponent(category)}`,
  })),
}));

const bufferCategoryLinks: SiteNavigationLink[] = BUFFER_CATEGORY_ORDER.map((category) => ({
  id: `buffer-category-${category}`,
  label: category,
  href: `/protocols?tab=buffers&category=${encodeURIComponent(category)}`,
}));

const resourceLinks: SiteNavigationLink[] = [
  {
    id: 'scenes',
    label: '应用与场景',
    href: '/scenes',
    children: sceneResourceLinks,
  },
  {
    id: 'protocol-library',
    label: '标准实验方法',
    href: '/protocols',
    children: protocolGroupLinks,
  },
  {
    id: 'buffers',
    label: '缓冲液配制',
    href: '/protocols?tab=buffers',
    children: bufferCategoryLinks,
  },
];

const academicLinks: SiteNavigationLink[] = [
  researchTrendLink,
  {
    id: 'journals',
    label: '期刊论文',
    href: '/academic-support/journals',
    children: DISCOVERY_JOURNALS.map((journal) => ({
      id: `journal-${journal.id}`,
      label: journal.name,
      href: `/academic-support/journals?journal=${journal.id}`,
    })),
  },
  {
    id: 'wechat-articles',
    label: '服务号文章',
    href: '/academic-support/articles',
  },
  {
    id: 'faqs',
    label: '常见问题',
    href: '/faq',
    children: experimentFaqCategories.map((category) => ({
      id: `faq-${category.id}`,
      label: category.name,
      href: `/faq#faq-${category.id}`,
    })),
  },
  {
    id: 'technical-support',
    label: '帮助与支持',
    href: '/help',
    children: [
      { id: 'contact-advisor', label: '联系技术顾问', href: '/contact' },
    ],
  },
];

export const siteNavigation: SiteNavigationItem[] = [
  {
    id: 'products',
    label: '产品中心',
    href: '/products',
    groups: [
      {
        id: 'product-brands',
        label: '品牌中心',
        links: productBrandLinks,
      },
      {
        id: 'product-catalog',
        label: '产品目录',
        links: productCategoryLinks,
      },
      {
        id: 'product-promotions',
        label: '促销产品',
        links: productPromotionLinks,
      },
    ],
    footerLinks: productFooterLinks,
  },
  {
    id: 'research-tools',
    label: '研究工具',
    href: '/research-tools',
    groups: [
      {
        id: 'research-tool-index',
        label: '研究工具',
        links: researchToolLinks,
      },
    ],
    footerLinks: researchToolLinks,
  },
  {
    id: 'resources',
    label: '资源中心',
    href: '/resources',
    groups: [
      {
        id: 'resource-library',
        label: '实验资源',
        links: resourceLinks,
      },
    ],
    footerLinks: resourceLinks,
  },
  {
    id: 'academic-support',
    label: '学术支持',
    href: '/academic-support',
    groups: [
      {
        id: 'academic-library',
        label: '学术资料',
        links: academicLinks,
      },
    ],
    footerLinks: academicLinks,
  },
  {
    id: 'about',
    label: '关于我们',
    href: '/about',
    groups: [
      {
        id: 'company',
        label: '公司信息',
        links: [
          { id: 'company-intro', label: '公司介绍', href: '/about' },
          { id: 'site-updates', label: '网站更新', href: '/updates' },
          { id: 'contact', label: '联系我们', href: '/contact' },
          { id: 'open-platform', label: '开放平台', href: '/open-platform' },
          { id: 'service-promise', label: '服务承诺', href: '/promise' },
          { id: 'legal-terms', label: '法律条款', href: '/legal' },
        ],
      },
    ],
    footerLinks: [
      { id: 'company-intro', label: '公司介绍', href: '/about' },
      { id: 'site-updates', label: '网站更新', href: '/updates' },
      { id: 'contact', label: '联系我们', href: '/contact' },
      { id: 'open-platform', label: '开放平台', href: '/open-platform' },
      { id: 'service-promise', label: '服务承诺', href: '/promise' },
      { id: 'legal-terms', label: '法律条款', href: '/legal' },
    ],
  },
];

export const mobileSiteNavigation = siteNavigation;

export const siteNavigationById = Object.fromEntries(
  siteNavigation.map((item) => [item.id, item]),
) as Record<SiteNavigationId, SiteNavigationItem>;

export function getNavigationLinkHref(link: SiteNavigationLink): string | undefined {
  return link.href;
}
