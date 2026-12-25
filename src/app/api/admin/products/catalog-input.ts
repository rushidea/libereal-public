import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { SessionUser } from '@/lib/session';
import { consumeSecurityStepUpGrant } from '@/lib/security/security-step-up';
import { VariantRemovalBlockedError } from '@/lib/variant-removal-guard';
import { normalizeApplicationToken } from '@/lib/product-facet-profiles';
import { MAX_PRODUCT_IMAGE_CAPTION_LENGTH, MAX_PRODUCT_IMAGES } from '@/lib/product-application-images';
import { isValidProductImageUrl } from '@/lib/productImage';

export class CatalogError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function isCatalogConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export function catalogErrorResponse(error: unknown, operation: string) {
  if (error instanceof CatalogError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof VariantRemovalBlockedError) {
    return NextResponse.json({ error: `${error.message}如需从前台隐藏，可将该规格停用。` }, { status: 409 });
  }
  if (isCatalogConflict(error)) {
    return NextResponse.json({ error: '该品牌下货号已存在，或位于回收站中。' }, { status: 409 });
  }
  console.error(`[admin/products ${operation}]`, error);
  return NextResponse.json({ error: '商品操作失败，请稍后重试。' }, { status: 500 });
}

export async function readCatalogBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new CatalogError('请求内容格式无效。');
  return body;
}

export function catalogStepUp(request: Request, body: Record<string, unknown>) {
  return {
    action: 'admin_sensitive' as const,
    token: request.headers.get('x-step-up-token')?.trim()
      || request.headers.get('x-admin-step-up-token')?.trim()
      || request.headers.get('x-admin-step-up')?.trim()
      || request.headers.get('stepUpToken')?.trim()
      || (typeof body.stepUpToken === 'string' ? body.stepUpToken.trim() : undefined),
  };
}

/**
 * Consume a product mutation's one-time step-up grant after all permissions
 * for that mutation have been checked.
 */
export async function consumeProductStepUp(
  admin: Pick<SessionUser, 'id' | 'sessionId'>,
  stepUp: ReturnType<typeof catalogStepUp>,
): Promise<NextResponse | null> {
  if (!stepUp.token) return null;
  if (!admin.sessionId || !(await consumeSecurityStepUpGrant(stepUp.token, {
    userId: admin.id,
    sessionId: admin.sessionId,
    action: 'admin_sensitive',
  }))) {
    return NextResponse.json({ error: '安全验证已失效，请重新验证' }, { status: 403 });
  }
  return null;
}

const text = z.string().trim();
const requiredText = text.min(1);
const nullableText = text.nullable().transform((value) => value || null);
const imageUrl = z.string().refine(isValidProductImageUrl).transform((value) => value.trim());
const primaryImageUrl = z.union([imageUrl, z.string().regex(/^ *$/).transform(() => null), z.null()]);
const numberValue = (value: unknown) => typeof value === 'string' && value.trim() ? Number(value) : value;
const nonnegative = z.number().nonnegative();
const requiredNumber = z.preprocess(numberValue, nonnegative);
const nullableNumber = z.preprocess(numberValue, nonnegative.nullable());
const nullableWeightKg = z.preprocess(numberValue, z.number().min(0).max(10_000).nullable());
const stringList = z.array(text).transform((values) => values.filter(Boolean));

const costVatRateSchema = z.preprocess(numberValue, z.number().min(0).max(1).nullable());
const costTaxBasisSchema = z.preprocess(
  (value) => (value === '' ? null : value),
  z.enum(['included', 'excluded']).nullable(),
);

const prices = {
  price: requiredNumber,
  originalPrice: nullableNumber.optional(),
  costPrice: nullableNumber.optional(),
  costTaxBasis: costTaxBasisSchema.optional(),
  costVatRate: costVatRateSchema.optional(),
  minimumSalePrice: nullableNumber.optional(),
};

export const variantPriceFields = ['price', 'originalPrice', 'costPrice', 'costTaxBasis', 'costVatRate', 'minimumSalePrice'] as const;
export const productPriceFields = [...variantPriceFields, 'pricingMode'] as const;

const newVariant = z.object({
  ...prices,
  price: requiredNumber.optional(),
  catalogNumber: requiredText,
  spec: requiredText,
  packageType: z.enum(['box', 'case', 'tier']).nullable().optional(),
  salesUnit: nullableText.optional(),
  baseQuantity: z.preprocess(numberValue, z.int32().min(1)).optional(),
  shippingWeightKg: nullableWeightKg.optional(),
  isActive: z.boolean().optional(),
});

const productImage = z.object({
  url: imageUrl,
  application: nullableText.transform((value) => value ? normalizeApplicationToken(value) : null).optional(),
  applicationRaw: text.max(100).nullable().transform((value) => value || null).optional(),
  caption: text.max(MAX_PRODUCT_IMAGE_CAPTION_LENGTH).nullable().transform((value) => value || null).optional(),
  kind: z.enum(['validation', 'packshot', 'gallery']).optional(),
  sortOrder: z.int32().optional(),
});

const productFields = z.object({
  ...prices,
  catalogNumber: requiredText,
  name: requiredText,
  brand: requiredText,
  pricingMode: z.enum(['fixed', 'inquiry']).optional(),
  isListed: z.boolean().optional(),
  loginOnly: z.boolean().optional(),
  hazardous: z.boolean().optional(),
  category: nullableText.optional(),
  subcategory: nullableText.optional(),
  type: nullableText.optional(),
  subBrand: nullableText.optional(),
  spec: nullableText.optional(),
  salesUnit: nullableText.optional(),
  target: nullableText.optional(),
  host: nullableText.optional(),
  description: nullableText.optional(),
  specificity: nullableText.optional(),
  productUsage: nullableText.optional(),
  speciesReactivity: nullableText.optional(),
  speciesPredicted: nullableText.optional(),
  imageUrl: primaryImageUrl.optional(),
  images: z.array(productImage).max(MAX_PRODUCT_IMAGES).optional(),
  casNumber: nullableText.optional(),
  leadTime: nullableText.optional(),
  storageTemp: nullableText.optional(),
  shippingWeightKg: nullableWeightKg.optional(),
  storageBuffer: nullableText.optional(),
  expiryDate: nullableText.optional(),
  lotNumber: nullableText.optional(),
  cloneNumber: nullableText.optional(),
  purity: nullableText.optional(),
  concentration: nullableText.optional(),
  molecularWeight: nullableNumber.optional(),
  isoelectricPoint: nullableNumber.optional(),
  cofaUrl: nullableText.optional(),
  sdsUrl: nullableText.optional(),
  applications: stringList.optional(),
  reactivity: stringList.optional(),
  pmids: stringList.optional(),
  filterTags: stringList.optional(),
});

export const createProductInput = productFields.extend({ variants: z.array(newVariant).max(500).optional() });
export const importProductInput = createProductInput.extend({ price: requiredNumber.nullish() });
const variantPatch = newVariant.partial().extend({ id: requiredText.optional() });
export const updateProductInput = productFields.partial().extend({
  id: requiredText,
  variants: z.array(variantPatch).max(500).optional(),
  removedVariantIds: z.array(requiredText).max(500).optional(),
  inStock: z.boolean().optional(),
  reason: text.optional(),
});

export const batchProductInput = z.object({
  ids: z.array(requiredText).min(1).max(500),
  action: z.enum(['list', 'unlist', 'set_hazardous', 'clear_hazardous', 'set_login_only', 'clear_login_only', 'set_category', 'soft_delete', 'restore']),
  category: requiredText.optional(),
  subcategory: nullableText.optional(),
  type: nullableText.optional(),
});

export const restoreProductInput = z.object({ catalogNumber: requiredText.optional() });

export type CreateProductInput = z.infer<typeof createProductInput>;
export type UpdateProductInput = z.infer<typeof updateProductInput>;
export type NewVariant = z.infer<typeof newVariant>;
export type BatchProductInput = z.infer<typeof batchProductInput>;

export function parseCatalogInput<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  const field = parsed.error.issues[0]?.path.join('.');
  throw new CatalogError(field ? `请检查字段 ${field} 的值。` : '请求内容格式无效。');
}

export function asNewVariant(input: z.infer<typeof variantPatch>): NewVariant {
  return parseCatalogInput(newVariant, input);
}
