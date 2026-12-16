import { productCategories } from '@/data/categories';
import type { BreadcrumbDropdownItem, BreadcrumbItem } from '@/components/Breadcrumb';

function buildL1DropdownItems(
  activeCategory?: string,
  includeAllCatalog = true,
): BreadcrumbDropdownItem[] {
  const items: BreadcrumbDropdownItem[] = [];
  if (includeAllCatalog) {
    items.push({
      label: '全部产品目录',
      href: '/products/catalog',
      active: !activeCategory,
    });
  }
  for (const category of productCategories) {
    items.push({
      label: category.name,
      href: `/products/catalog?cat=${encodeURIComponent(category.name)}`,
      active: activeCategory === category.name,
    });
  }
  return items;
}

function buildL2DropdownItems(
  categoryName: string,
  activeSub?: string,
): BreadcrumbDropdownItem[] | undefined {
  const category = productCategories.find((c) => c.name === categoryName);
  if (!category || category.sub.length === 0) return undefined;
  return category.sub.map((s) => ({
    label: s.name,
    href: `/products/catalog?cat=${encodeURIComponent(category.name)}&sub=${encodeURIComponent(s.name)}`,
    active: activeSub === s.name,
  }));
}

function buildL3DropdownItems(
  categoryName: string,
  subName: string,
  activeType?: string,
): BreadcrumbDropdownItem[] | undefined {
  const category = productCategories.find((c) => c.name === categoryName);
  const sub = category?.sub.find((s) => s.name === subName);
  if (!sub?.child || sub.child.length === 0) return undefined;
  return sub.child.map((child) => ({
    label: child,
    href: `/products/catalog?cat=${encodeURIComponent(categoryName)}&sub=${encodeURIComponent(subName)}&type=${encodeURIComponent(child)}`,
    active: activeType === child,
  }));
}

/**
 * 产品中心首页的面包屑（附带全部分类快速跳转下拉）。
 */
export function buildProductsHomeBreadcrumbItems(): BreadcrumbItem[] {
  return [
    { label: '首页', href: '/' },
    {
      label: '产品中心',
      dropdownItems: buildL1DropdownItems(undefined, true),
    },
  ];
}

/**
 * 方案 B：选中分类时省略中间的「产品目录」节点，同时在各层级保留下级下拉菜单。
 */
export function buildProductCatalogBreadcrumbItems({
  cat,
  sub,
  type,
  query,
  promotion,
}: {
  cat?: string;
  sub?: string;
  type?: string;
  query?: string;
  promotion?: boolean;
}): BreadcrumbItem[] {
  const items: BreadcrumbItem[] = [
    { label: '首页', href: '/' },
    {
      label: '产品中心',
      href: '/products',
      dropdownItems: buildL1DropdownItems(cat || undefined, true),
    },
  ];

  if (cat) {
    items.push({
      label: cat,
      href: `/products/catalog?cat=${encodeURIComponent(cat)}`,
      dropdownItems: buildL2DropdownItems(cat, sub || undefined),
    });

    if (sub) {
      items.push({
        label: sub,
        href: `/products/catalog?cat=${encodeURIComponent(cat)}&sub=${encodeURIComponent(sub)}`,
        dropdownItems: buildL3DropdownItems(cat, sub, type || undefined),
      });

      if (type) {
        items.push({
          label: type,
          dropdownItems: buildL3DropdownItems(cat, sub, type),
        });
      }
    }

    if (query) {
      items.push({ label: `搜索 "${query}"` });
    }
    return items;
  }

  if (query) {
    items.push({ label: `搜索 "${query}"` });
  } else if (promotion) {
    items.push({ label: '促销产品' });
  } else {
    items.push({ label: '产品目录' });
  }

  return items;
}

/**
 * 产品详情页的面包屑（保留分类路径及各级快速跳转下拉）。
 */
export function buildProductDetailBreadcrumbItems({
  name,
  category,
  subcategory,
  type,
}: {
  name: string;
  category?: string | null;
  subcategory?: string | null;
  type?: string | null;
}): BreadcrumbItem[] {
  const items: BreadcrumbItem[] = [
    { label: '首页', href: '/' },
    {
      label: '产品中心',
      href: '/products',
      dropdownItems: buildL1DropdownItems(category || undefined, true),
    },
  ];

  if (category) {
    items.push({
      label: category,
      href: `/products/catalog?cat=${encodeURIComponent(category)}`,
      dropdownItems: buildL2DropdownItems(category, subcategory || undefined),
    });

    if (subcategory) {
      items.push({
        label: subcategory,
        href: `/products/catalog?cat=${encodeURIComponent(category)}&sub=${encodeURIComponent(subcategory)}`,
        dropdownItems: buildL3DropdownItems(category, subcategory, type || undefined),
      });
    }
  }

  items.push({ label: name });
  return items;
}

/**
 * 多品牌同名货号消歧页的面包屑。
 */
export function buildProductChoiceBreadcrumbItems(catalogId: string): BreadcrumbItem[] {
  return [
    { label: '首页', href: '/' },
    {
      label: '产品中心',
      href: '/products',
      dropdownItems: buildL1DropdownItems(undefined, true),
    },
    { label: `货号 ${catalogId}` },
  ];
}
