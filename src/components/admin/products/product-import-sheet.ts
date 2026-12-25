import { normalizeSpreadsheetCell } from '@/lib/csv-parser';
import { MAX_PRODUCT_IMPORT } from '@/lib/product-import-contract';
import type { CatalogImportDraft, PricingMode } from './types';

const fields = {
  catalogNumber: ['商品货号', '货号', 'catalogNumber', 'SKU'],
  name: ['商品名称', '产品名称', '商品名', 'name'],
  brand: ['品牌', 'brand'],
  subBrand: ['子品牌', 'subBrand'],
  category: ['一级分类', 'category'],
  subcategory: ['二级分类', 'subcategory'],
  type: ['三级分类', 'type'],
  spec: ['商品规格', '主规格', 'spec'],
  salesUnit: ['销售单位', 'salesUnit'],
  shippingWeightKg: ['计费重量(kg)', '计费重量', '重量(kg)', 'shippingWeightKg'],
  pricingMode: ['定价模式', 'pricingMode'],
  originalPrice: ['目录价', 'originalPrice'],
  price: ['日常售价', '售价', '日常价', 'price'],
  costPrice: ['进货价', 'costPrice'],
  costTaxBasis: ['进价税基', 'costTaxBasis'],
  costVatRate: ['进价税率', 'costVatRate'],
  minimumSalePrice: ['最低成交价', 'minimumSalePrice'],
  variantCatalog: ['规格货号', 'variantCatalogNumber'],
  variantSpec: ['规格名称', 'variantSpec'],
  variantUnit: ['规格销售单位', 'variantSalesUnit'],
  packageType: ['包装类型', 'packageType'],
  baseQuantity: ['最小单位基数', 'baseQuantity'],
  variantShippingWeightKg: ['规格计费重量(kg)', '规格重量(kg)', 'variantShippingWeightKg'],
  variantOriginalPrice: ['规格目录价', 'variantOriginalPrice'],
  variantPrice: ['规格日常售价', '规格日常价', 'variantPrice'],
  variantCostPrice: ['规格进货价', 'variantCostPrice'],
  variantMinimumSalePrice: ['规格最低成交价', 'variantMinimumSalePrice'],
};

export const importTemplateHeaders = Object.values(fields).map(([label]) => label);
const keys = Object.keys(fields) as Array<keyof typeof fields>;
const clean = (value: unknown) => String(normalizeSpreadsheetCell(value) ?? '').trim();
const headerKey = (value: string) => value.replace(/\s+/g, '').toLowerCase();

function parseMoney(value: string, label: string): number | undefined {
  if (!value) return undefined;
  const amount = Number(value.replace(/^[¥￥]\s*/, '').replace(/[,，]/g, ''));
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`${label}必须是非负数。`);
  return amount;
}

function parseWeightKg(value: string, label: string): number | undefined {
  if (!value) return undefined;
  const weight = Number(value.replace(/kg$/i, '').replace(/[,，]/g, '').trim());
  if (!Number.isFinite(weight) || weight < 0 || weight > 10_000) {
    throw new Error(`${label}须在 0 到 10000 之间。`);
  }
  return weight;
}

function parseTaxBasis(value: string) {
  if (!value) return undefined;
  if (value === '未设置') return null;
  if (['含税进价', '含税', 'included'].includes(value.toLowerCase())) return 'included' as const;
  if (['未税进价', '未税', 'excluded'].includes(value.toLowerCase())) return 'excluded' as const;
  throw new Error('进价税基请填写含税进价或未税进价。');
}

function parseVatRate(value: string) {
  if (!value) return undefined;
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) throw new Error('进价税率须在 0 到 1 之间。');
  return rate;
}

function parseMode(value: string): PricingMode | undefined {
  if (!value) return undefined;
  if (['fixed', '固定价', '固定'].includes(value.toLowerCase())) return 'fixed';
  if (['inquiry', '仅询价', '需询价', '询价'].includes(value.toLowerCase())) return 'inquiry';
  throw new Error('定价模式请填写固定价或仅询价。');
}

function parsePackageType(value: string) {
  switch (value.toLowerCase()) {
    case '': case '普通规格': return undefined;
    case 'box': case '盒装': return 'box' as const;
    case 'case': case '整箱': return 'case' as const;
    case 'tier': case '阶梯包装': return 'tier' as const;
    default: throw new Error('包装类型请填写盒装、整箱或阶梯包装。');
  }
}

export function parseProductImportSheet(rows: unknown[][]) {
  const firstRow = rows.findIndex((row) => row.some((cell) => Boolean(clean(cell))));
  if (firstRow < 0) throw new Error('表格没有内容。');
  const headers = rows[firstRow].map((value) => headerKey(clean(value)));
  const indexes = new Map(keys.map((key) => [key, headers.findIndex((label) => fields[key].some((alias) => headerKey(alias) === label))]));
  if (['catalogNumber', 'name', 'brand'].some((key) => indexes.get(key as keyof typeof fields) === -1)) {
    throw new Error('表头需要包含商品货号、商品名称和品牌。');
  }

  const products = new Map<string, CatalogImportDraft>();
  const issues: Array<{ row: number; message: string }> = [];
  for (const [index, row] of rows.entries()) {
    if (index <= firstRow || !row.some((cell) => Boolean(clean(cell)))) continue;
    const read = (key: keyof typeof fields) => clean(row[indexes.get(key) ?? -1]);
    const optional = (key: keyof typeof fields) => read(key) || undefined;
    const money = (key: keyof typeof fields) => parseMoney(read(key), fields[key][0]);
    try {
      const catalogNumber = read('catalogNumber');
      const brand = read('brand');
      if (!catalogNumber || !brand) throw new Error('请填写商品货号和品牌。');
      const key = JSON.stringify([brand, catalogNumber.toLowerCase()]);
      const previous = products.get(key);
      const name = read('name');
      if (!name && !previous) throw new Error('请填写商品名称。');
      const values = {
        name: name || previous?.name || '',
        subBrand: optional('subBrand'), category: optional('category'), subcategory: optional('subcategory'), type: optional('type'),
        spec: optional('spec'), salesUnit: optional('salesUnit'), pricingMode: parseMode(read('pricingMode')),
        shippingWeightKg: parseWeightKg(read('shippingWeightKg'), fields.shippingWeightKg[0]),
        costTaxBasis: parseTaxBasis(read('costTaxBasis')), costVatRate: parseVatRate(read('costVatRate')),
        price: money('price'), originalPrice: money('originalPrice'), costPrice: money('costPrice'), minimumSalePrice: money('minimumSalePrice'),
      };
      const variantCatalog = read('variantCatalog');
      const variantSpec = read('variantSpec');
      let variant: CatalogImportDraft['variants'][number] | undefined;
      if (variantCatalog || variantSpec || keys.slice(keys.indexOf('variantCatalog')).some((key) => read(key))) {
        if (!variantCatalog || !variantSpec) throw new Error('填写规格信息时需要同时提供规格货号和规格名称。');
        if (previous?.variants.some((item) => item.catalogNumber.toLowerCase() === variantCatalog.toLowerCase())) {
          throw new Error('同一商品下的规格货号重复。');
        }
        const rawQuantity = read('baseQuantity');
        const baseQuantity = rawQuantity ? Number(rawQuantity) : undefined;
        if (baseQuantity !== undefined && (!Number.isInteger(baseQuantity) || baseQuantity < 1 || baseQuantity > 2_147_483_647)) {
          throw new Error('最小单位基数必须是大于 0 的整数。');
        }
        variant = {
          catalogNumber: variantCatalog, spec: variantSpec, packageType: parsePackageType(read('packageType')),
          salesUnit: optional('variantUnit'), baseQuantity,
          shippingWeightKg: parseWeightKg(read('variantShippingWeightKg'), fields.variantShippingWeightKg[0]),
          price: money('variantPrice'), originalPrice: money('variantOriginalPrice'),
          costPrice: money('variantCostPrice'), minimumSalePrice: money('variantMinimumSalePrice'),
        };
      }

      const definedValues = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
      if (previous && Object.entries(definedValues).some(([key, value]) => {
        const prior = previous[key as keyof CatalogImportDraft];
        return prior !== undefined && prior !== value;
      })) throw new Error('同一商品的基础资料或价格不一致，请检查重复行。');
      products.set(key, {
        ...previous, ...definedValues, name: values.name, brand, catalogNumber: previous?.catalogNumber ?? catalogNumber,
        variants: [...(previous?.variants ?? []), ...(variant ? [variant] : [])],
      });
    } catch (error) {
      issues.push({ row: index + 1, message: error instanceof Error ? error.message : '无法读取这一行。' });
    }
  }
  if (products.size > MAX_PRODUCT_IMPORT) throw new Error(`单次最多导入 ${MAX_PRODUCT_IMPORT} 个商品。`);
  return { drafts: [...products.values()], issues };
}
