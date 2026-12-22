import type { Prisma, Product, ProductVariant } from '@prisma/client';
import { writeAuditLog, type AuditEntry } from '@/lib/audit';
import { enqueueBackgroundTask } from '@/lib/background-tasks';
import { editSupplierInventory, effectivePool, initialStock, poolSelect, setActualInventory } from '@/lib/inventory';
import { ensureProductTaxonomy, recordProductPriceChanges, replaceGeneratedProductRecords } from '@/lib/product-catalog-records';
import { invalidateProductFilters } from '@/lib/product-filter-cache';
import { advanceSearchIndexVersion } from '@/lib/product-search-index-version';
import { assertVariantsCanBeRemoved } from '@/lib/variant-removal-guard';
import {
  asNewVariant, CatalogError, productPriceFields, variantPriceFields,
  type BatchProductInput, type CreateProductInput, type NewVariant, type UpdateProductInput,
} from './catalog-input';
import { catalogImagesQuery, parseCatalogStringList } from './catalog-query';

type Tx = Prisma.TransactionClient;
type Actor = { id: string; email: string };
type PriceField = typeof productPriceFields[number];

const emptyPrices = { price: null, originalPrice: null, promotionalPrice: null, costPrice: null, minimumSalePrice: null };
const generatedFields = ['target', 'host', 'cloneNumber', 'purity', 'concentration', 'applications', 'reactivity', 'cofaUrl', 'sdsUrl'] as const;

const ownStockAvailableError = '当前商品仍有自有可用现货，请先在商品管理中下架或前往库存管理调整/隔离对应批次。';
const ownOnlyEmptyError = '自有库存模式可用数为 0 时无法直接设为有货，请录入库存或切换厂家供货模式。';

function serializeCatalogLists<T extends {
  applications?: string[]; reactivity?: string[]; pmids?: string[]; filterTags?: string[];
}>(fields: T) {
  const { applications, reactivity, pmids, filterTags, ...rest } = fields;
  return {
    ...rest,
    applications: applications === undefined ? undefined : JSON.stringify(applications),
    reactivity: reactivity === undefined ? undefined : JSON.stringify(reactivity),
    pmids: pmids === undefined ? undefined : JSON.stringify(pmids),
    filterTags: filterTags === undefined ? undefined : JSON.stringify(filterTags),
  };
}

function diff<T extends object>(previous: object, patch: T): Partial<T> {
  return Object.fromEntries(Object.entries(patch).filter(([field, value]) =>
    value !== undefined && value !== previous[field as keyof typeof previous],
  )) as Partial<T>;
}

function hasFields(patch: object, keys: readonly string[]): boolean {
  return keys.some((key) => Object.hasOwn(patch, key) && patch[key as keyof typeof patch] !== undefined);
}

function auditValues(patch: object, allowed: (field: string) => boolean = () => true) {
  // audit.read is independent of costing access. Monetary cost values live in ProductPrice.
  return Object.fromEntries(Object.entries(patch).filter(([field, value]) =>
    allowed(field) && field !== 'costPrice' && value !== undefined,
  ));
}

function auditChanges(previous: Product | ProductVariant, patch: object, pricing: boolean) {
  const pick = (field: string) => productPriceFields.includes(field as PriceField) === pricing;
  const after = auditValues(patch, pick);
  const before = Object.fromEntries(Object.keys(after).map((key) => [key, previous[key as keyof typeof previous]]));
  return { before, after, ...(pricing && Object.hasOwn(patch, 'costPrice') ? { costPriceChanged: true } : {}) };
}

function auditProduct(tx: Tx, actor: Actor, id: string, entry: Omit<AuditEntry, 'actorId' | 'actorEmail' | 'targetType' | 'targetId'>) {
  return writeAuditLog({ ...entry, actorId: actor.id, actorEmail: actor.email, targetType: 'Product', targetId: id }, tx);
}

async function syncGeneratedFields(tx: Tx, product: Product) {
  await replaceGeneratedProductRecords(tx, product.id, {
    target: product.target,
    host: product.host,
    cloneNumber: product.cloneNumber,
    purity: product.purity,
    concentration: product.concentration,
    applications: parseCatalogStringList(product.applications),
    reactivity: parseCatalogStringList(product.reactivity),
    cofaUrl: product.cofaUrl,
    sdsUrl: product.sdsUrl,
  });
}

function assertUniqueVariantCatalogs(variants: Array<{ catalogNumber: string }>) {
  const catalogs = new Set(variants.map(({ catalogNumber }) => catalogNumber.toLowerCase()));
  if (catalogs.size !== variants.length) throw new CatalogError('同一商品下的规格货号不能重复。', 409);
}

function supplierStatusPatch(inStock: boolean) {
  return {
    supplierStatus: inStock ? 'in_stock' : 'out_of_stock',
    supplierQuantity: inStock ? null : 0,
    supplierStatusLocked: true,
  };
}

async function syncCatalogImages(tx: Tx, productId: string, images: NonNullable<CreateProductInput['images']>) {
  const seenUrls = new Set<string>();
  const existing = images.length ? await tx.productImage.findMany({
    where: { productId, url: { in: images.map(({ url }) => url) } },
    ...catalogImagesQuery,
  }) : [];
  const existingByUrl = new Map(existing.map((image) => [image.url, image]));
  const added: Prisma.ProductImageCreateManyInput[] = [];
  let updatedCount = 0;
  let reordered = false;

  for (const [index, image] of images.entries()) {
    const { url, application, applicationRaw, caption, kind, sortOrder = index } = image;
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    const fields = { application, applicationRaw, caption, kind, sortOrder };
    const previous = existingByUrl.get(url);
    if (!previous) {
      added.push({ ...fields, url, productId, source: 'admin' });
      continue;
    }

    const data = diff(previous, fields);
    if (Object.keys(data).length) {
      await tx.productImage.update({ where: { id: previous.id }, data });
      updatedCount += 1;
      reordered ||= data.sortOrder !== undefined;
    }
  }

  const { count: removedCount } = await tx.productImage.deleteMany({
    where: { productId, ...(seenUrls.size ? { url: { notIn: [...seenUrls] } } : {}) },
  });
  if (added.length) await tx.productImage.createMany({ data: added });
  return {
    existing,
    changed: added.length + removedCount + updatedCount > 0,
    previousCount: existing.length + removedCount,
    summary: { addedCount: added.length, removedCount, updatedCount, reordered, imageCount: seenUrls.size },
  };
}

export async function createCatalogProduct(tx: Tx, input: CreateProductInput, actor: Actor, reason: string) {
  const { variants = [], images, ...fields } = input;
  assertUniqueVariantCatalogs(variants);
  const data = serializeCatalogLists(fields);
  const profile = await ensureProductTaxonomy(tx, {
    brand: data.brand, category: data.category ?? null, subcategory: data.category ? data.subcategory ?? null : null,
  });
  const product = await tx.product.create({
    data: { ...data, ...profileIds(profile), inStock: false, stockQuantity: 0 },
  });
  await syncGeneratedFields(tx, product);
  await recordProductPriceChanges(tx, product.id, emptyPrices, product, actor.id);
  const createdVariants = [];
  for (const variant of variants) {
    const created = await tx.productVariant.create({ data: { ...variant, price: variant.price ?? 0, productId: product.id } });
    if (hasFields(variant, variantPriceFields)) {
      await recordProductPriceChanges(tx, product.id, emptyPrices, created, actor.id, created.id);
    }
    createdVariants.push(created);
  }
  const imageChanges = images === undefined ? undefined : await syncCatalogImages(tx, product.id, images);
  await auditProduct(tx, actor, product.id, {
    action: 'product.create', resource: 'products', reason,
    after: {
      ...auditValues(data), isListed: product.isListed, pricingMode: product.pricingMode,
      variants: createdVariants.map((variant) => auditValues(variant, (field) => field !== 'promotionalPrice' && field !== 'productId')),
      ...(imageChanges ? { imageCount: imageChanges.summary.imageCount } : {}),
    },
    ...(imageChanges ? { metadata: { images: imageChanges.summary } } : {}),
  });
  return {
    ...product,
    variants: createdVariants,
    ...(imageChanges ? { images: await tx.productImage.findMany({ where: { productId: product.id }, ...catalogImagesQuery }) } : {}),
  };
}

function profileIds(profile: Awaited<ReturnType<typeof ensureProductTaxonomy>>) {
  return { brandRecordId: profile.brandId, categoryRecordId: profile.categoryId, subcategoryRecordId: profile.subcategoryId };
}

function planVariants(previous: ProductVariant[], incoming?: UpdateProductInput['variants'], removeIds?: string[]) {
  const current = new Map(previous.map((variant) => [variant.id, variant]));
  const seen = new Set<string>();
  const created: NewVariant[] = [];
  const updates: Array<{ previous: ProductVariant; data: Partial<NewVariant>; explicitCost: boolean }> = [];
  for (const { id, ...fields } of incoming ?? []) {
    if (!id) {
      created.push(asNewVariant(fields));
      continue;
    }
    const variant = current.get(id);
    if (!variant || seen.has(id)) throw new CatalogError('规格已变更，请重新打开商品后再保存。');
    seen.add(id);
    updates.push({
      previous: variant,
      data: diff(variant, fields),
      explicitCost: fields.costPrice !== undefined || fields.costTaxBasis !== undefined || fields.costVatRate !== undefined,
    });
  }

  const remove = new Set(removeIds ?? []);
  if (removeIds === undefined && incoming !== undefined) {
    for (const { id } of previous) if (!seen.has(id)) remove.add(id);
  }
  if ([...remove].some((id) => !current.has(id) || seen.has(id))) {
    throw new CatalogError('规格已变更，请重新打开商品后再保存。');
  }
  const removed = previous.filter(({ id }) => remove.has(id));
  return { created, updates, removed };
}

export async function updateCatalogProduct(
  tx: Tx, input: UpdateProductInput, stockQuantity: number | undefined, actor: Actor,
  rights: { mayReadCost: boolean; mayWritePrices: boolean; dryRun?: boolean },
) {
  const { id, variants, removedVariantIds, images, inStock, reason, ...fields } = input;
  const previous = await tx.product.findUnique({ where: { id }, include: { variants: true } });
  if (!previous) throw new CatalogError('产品不存在或已删除。', 404);
  if (previous.deletedAt) throw new CatalogError('该产品已删除，请先从回收站恢复。', 409);

  const patch = diff(previous, serializeCatalogLists(fields));
  const plan = planVariants(previous.variants, variants, removedVariantIds);
  // A caller who cannot read costs must not be able to test a guessed value for equality.
  const blindCostInput = !rights.mayReadCost && (
    fields.costPrice !== undefined
    || fields.costTaxBasis !== undefined
    || fields.costVatRate !== undefined
    || plan.updates.some(({ explicitCost }) => explicitCost)
    || plan.created.some((variant) =>
      variant.costPrice !== undefined || variant.costTaxBasis !== undefined || variant.costVatRate !== undefined)
  );
  const changedPrices = hasFields(patch, productPriceFields)
    || plan.updates.some(({ data }) => hasFields(data, variantPriceFields))
    || plan.created.some((variant) => hasFields(variant, variantPriceFields));
  const changesVariantMembership = plan.created.length > 0 || plan.removed.length > 0;
  if ((blindCostInput || changedPrices || changesVariantMembership) && !rights.mayWritePrices) return { requiresPricing: true } as const;
  if (rights.dryRun) return { requiresPricing: false } as const;

  // Existing duplicate catalog numbers do not block an unrelated change such as deactivation.
  if (plan.created.length || plan.updates.some(({ data }) => data.catalogNumber !== undefined)) {
    const removedIds = new Set(plan.removed.map(({ id }) => id));
    const renamed = new Map(plan.updates.map(({ previous, data }) => [previous.id, data.catalogNumber]));
    assertUniqueVariantCatalogs([
      ...previous.variants.filter(({ id }) => !removedIds.has(id))
        .map(({ id, catalogNumber }) => ({ catalogNumber: renamed.get(id) ?? catalogNumber })),
      ...plan.created,
    ]);
  }

  const taxonomyChanged = hasFields(patch, ['brand', 'category', 'subcategory']);
  const taxonomy = taxonomyChanged ? await ensureProductTaxonomy(tx, {
    brand: patch.brand ?? previous.brand,
    category: patch.category === undefined ? previous.category : patch.category,
    subcategory: patch.subcategory === undefined ? previous.subcategory : patch.subcategory,
  }) : undefined;

  const variantsChanged = changesVariantMembership
    || plan.updates.some(({ data }) => Object.keys(data).length > 0);
  const stockChanged = stockQuantity !== undefined && (stockQuantity < 0 || stockQuantity !== previous.stockQuantity);
  const statusChanged = inStock !== undefined && inStock !== previous.inStock;
  if (inStock !== undefined) {
    const account = await tx.inventoryAccount.findFirst({ where: { productId: id, variantId: null }, select: poolSelect });
    const pool = account ? effectivePool(account) : initialStock(previous.stockQuantity, previous.inStock);
    // A status edit must never hide physical stock, even on a supplier-only account.
    if (!inStock && ((stockQuantity ?? 0) > 0 || pool.availableQuantity > 0)) {
      throw new CatalogError(ownStockAvailableError, 409);
    }
    const counting = stockChanged && stockQuantity >= 0;
    const ownOnly = counting ? pool.stockMode !== 'hybrid' : !stockChanged && pool.stockMode === 'own_only';
    const available = counting ? stockQuantity - (account?.reservedQuantity ?? 0) : pool.availableQuantity;
    if (inStock && ownOnly && available <= 0) throw new CatalogError(ownOnlyEmptyError, 409);
  }
  const imageChanges = images === undefined ? undefined : await syncCatalogImages(tx, id, images);
  const changed = Object.keys(patch).length > 0 || variantsChanged || imageChanges?.changed || stockChanged || statusChanged;
  if (!changed) {
    const product = imageChanges ? { ...previous, images: imageChanges.existing } : previous;
    return { product, changed } as const;
  }

  await assertVariantsCanBeRemoved(tx, plan.removed);
  const product = await tx.product.update({
    where: { id }, data: { ...patch, ...(taxonomy && profileIds(taxonomy)), updatedAt: new Date() },
  });
  if (hasFields(patch, generatedFields)) await syncGeneratedFields(tx, product);
  if (hasFields(patch, variantPriceFields)) await recordProductPriceChanges(tx, id, previous, product, actor.id);
  if (plan.removed.length) {
    await tx.productVariant.deleteMany({ where: { productId: id, id: { in: plan.removed.map(({ id }) => id) } } });
  }

  const variantEdits = [];
  const variantPriceEdits = [];
  for (const { previous, data } of plan.updates) {
    if (Object.keys(data).length === 0) continue;
    const variant = await tx.productVariant.update({ where: { id: previous.id }, data });
    if (hasFields(data, variantPriceFields)) {
      await recordProductPriceChanges(tx, id, previous, variant, actor.id, variant.id);
      variantPriceEdits.push({ id: variant.id, ...auditChanges(previous, data, true) });
    }
    const changes = auditChanges(previous, data, false);
    if (Object.keys(changes.after).length) variantEdits.push({ id: variant.id, ...changes });
  }
  for (const entry of plan.created) {
    const variant = await tx.productVariant.create({ data: { ...entry, price: entry.price ?? 0, productId: id } });
    variantEdits.push({ id: variant.id, after: auditValues(entry, (field) => !productPriceFields.includes(field as PriceField)) });
    if (hasFields(entry, variantPriceFields)) {
      await recordProductPriceChanges(tx, id, emptyPrices, variant, actor.id, variant.id);
      variantPriceEdits.push({ id: variant.id, ...auditChanges(variant, entry, true), before: null });
    }
  }

  if (stockChanged) {
    try {
      if (stockQuantity < 0) {
        // Older editors send a negative value for supplier availability. Keep
        // counted stock intact and never persist that sentinel in the ledger.
        await editSupplierInventory(tx, id, null, { stockMode: 'supplier_sync', ...supplierStatusPatch(inStock !== false) }, actor.id);
      } else {
        const account = await setActualInventory(tx, { productId: id, actualQuantity: stockQuantity, reason: '商品管理人工调整库存', actorId: actor.id });
        if (account.stockMode === 'supplier_sync') await editSupplierInventory(tx, id, null, { stockMode: 'own_only' }, actor.id);
        if (account.stockMode === 'hybrid' && statusChanged && !account.availableQuantity) {
          await editSupplierInventory(tx, id, null, supplierStatusPatch(inStock), actor.id);
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'BATCH_ADJUSTMENT_REQUIRED') {
        throw new CatalogError('库存已按批次管理，请在库存管理中逐批调整。', 409);
      }
      if (error instanceof Error && error.message === 'INVENTORY_BELOW_RESERVED') {
        throw new CatalogError('库存数量不能低于已预留数量。', 409);
      }
      throw error;
    }
  } else if (statusChanged) {
    // Keep the existing mode. Only the inventory service writes the derived mirror.
    await editSupplierInventory(tx, id, null, supplierStatusPatch(inStock), actor.id);
  }

  const saved = await tx.product.findUniqueOrThrow({
    where: { id },
    include: { variants: { orderBy: { catalogNumber: 'asc' } }, images: imageChanges ? catalogImagesQuery : false },
  });
  const basic = auditChanges(previous, patch, false);
  if (Object.keys(basic.after).length || variantEdits.length || plan.removed.length || imageChanges?.changed || stockChanged || statusChanged) {
    await auditProduct(tx, actor, id, {
      action: 'product.updated', resource: 'products', reason,
      before: {
        ...basic.before,
        ...(stockChanged || statusChanged ? { stockQuantity: previous.stockQuantity, inStock: previous.inStock } : {}),
        ...(imageChanges?.changed ? { imageCount: imageChanges.previousCount } : {}),
      },
      after: {
        ...basic.after,
        ...(stockChanged || statusChanged ? { stockQuantity: saved.stockQuantity, inStock: saved.inStock } : {}),
        ...(imageChanges?.changed ? { imageCount: imageChanges.summary.imageCount } : {}),
      },
      metadata: {
        variants: variantEdits,
        removedVariants: plan.removed.map(({ id, catalogNumber, spec }) => ({ id, catalogNumber, spec })),
        ...(imageChanges?.changed ? { images: imageChanges.summary } : {}),
      },
    });
  }
  if (changedPrices) {
    const { before, after, costPriceChanged } = auditChanges(previous, patch, true);
    await auditProduct(tx, actor, id, {
      action: 'product.price_changed', resource: 'pricing', reason,
      before, after, metadata: { costPriceChanged, variants: variantPriceEdits },
    });
  }
  await advanceSearchIndexVersion(tx);
  return { product: saved, changed } as const;
}

export async function changeProductTrashState(
  tx: Tx, product: Pick<Product, 'id' | 'deletedAt' | 'isListed' | 'catalogNumber' | 'name' | 'brand'>,
  action: 'soft_delete' | 'restore', actor: Actor, catalogNumber?: string,
) {
  const deleting = action === 'soft_delete';
  if (deleting === Boolean(product.deletedAt)) return false;
  const data = { deletedAt: deleting ? new Date() : null, isListed: false, catalogNumber: catalogNumber ?? product.catalogNumber };
  await tx.product.update({ where: { id: product.id }, data });
  await auditProduct(tx, actor, product.id, {
    action: deleting ? 'product.deleted' : 'product.restored', resource: 'products',
    before: product, after: data, reason: deleting ? '移入商品回收站' : '从商品回收站恢复为下架',
  });
  return true;
}

export async function batchChangeProducts(tx: Tx, input: BatchProductInput, actor: Actor) {
  const { action, category, subcategory, type } = input;
  if (action === 'set_category' && !category) throw new CatalogError('请选择一级分类。');
  const ids = [...new Set(input.ids)];
  const products = await tx.product.findMany({
    where: { id: { in: ids }, deletedAt: action === 'restore' ? { not: null } : null },
    select: { id: true, name: true, catalogNumber: true, brand: true, category: true, subcategory: true, type: true, isListed: true, hazardous: true, loginOnly: true, pricingMode: true, deletedAt: true },
  });
  let updatedCount = 0;
  for (const product of products) {
    if (action === 'soft_delete' || action === 'restore') {
      if (await changeProductTrashState(tx, product, action, actor)) updatedCount += 1;
      continue;
    }
    const fields = action === 'set_category' ? { category, subcategory: subcategory ?? null, type: type ?? null }
      : action === 'list' || action === 'unlist' ? { isListed: action === 'list' }
      : action === 'set_login_only' ? { loginOnly: true, pricingMode: 'inquiry' }
      : action === 'clear_login_only' ? { loginOnly: false }
      : { hazardous: action === 'set_hazardous' };
    const patch = diff(product, fields);
    if (Object.keys(patch).length === 0) continue;
    const taxonomy = category && action === 'set_category'
      ? await ensureProductTaxonomy(tx, { brand: product.brand, category, subcategory: subcategory ?? null }) : undefined;
    await tx.product.update({ where: { id: product.id }, data: { ...patch, ...(taxonomy && profileIds(taxonomy)) } });
    await auditProduct(tx, actor, product.id, {
      action: 'product.updated', resource: 'products', ...auditChanges(product as Product, patch, false),
      metadata: { batchAction: action },
    });
    updatedCount += 1;
  }
  if (updatedCount) await advanceSearchIndexVersion(tx);
  return { updatedCount, skippedCount: ids.length - updatedCount };
}

export async function refreshCatalogViews(source: string) {
  try {
    invalidateProductFilters();
  } catch (error) {
    console.error('[admin/products filter invalidation]', error);
  }
  try {
    await enqueueBackgroundTask('search.index_update', { source }, {
      priority: -5, dedupeKey: `search-index-update:${Math.floor(Date.now() / 60000)}`,
    });
  } catch (error) {
    console.error('[admin/products search task]', error);
  }
}
