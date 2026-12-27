import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { productCategories } from '@/data/categories';
import { PRODUCT_ATTRIBUTE_FACET_REGISTRY } from '@/lib/product-facet-profiles';
import { prisma } from '@/lib/prisma';
import {
  brainV2BrandPricingVersion,
  CANONICAL_APPLICATION_TOKENS,
  CANONICAL_CLONALITY_VALUES,
  getBrandSubBrands,
  hashInventoryAccountSnapshot,
} from './brain-v2-catalog-helpers';
import { ledgerPage, ledgerRecent, ledgerTake } from './brain-v2-ledger-source';
import { brainV2Privacy } from './brain-v2-redaction';
import { brainV2BrandId, BrainV2Error, brainV2Pagination, brainV2QueryText } from './brain-v2-route';

export const brainV2PricingAdminQuery = z.strictObject({
  ...brainV2Pagination,
  q: brainV2QueryText.optional(),
  brandId: brainV2BrandId.optional(),
  includeTaxonomy: z.enum(['0', '1']).default('1'),
  stockOnly: z.enum(['0', '1']).default('0'),
});

export async function readBrainV2PricingAdmin(input: z.infer<typeof brainV2PricingAdminQuery>) {
  return prisma.$transaction(async tx => {
    const brandWhere: Prisma.BrandWhereInput = {
      isActive: true,
      ...(input.brandId ? { id: input.brandId } : {}),
      ...(input.q ? { name: { contains: input.q } } : {}),
    };
    const inventoryWhere: Prisma.InventoryAccountWhereInput = {
      product: {
        deletedAt: null,
        ...(input.brandId ? { brandRecordId: input.brandId } : {}),
        ...(input.q
          ? {
              OR: [
                { name: { contains: input.q } },
                { catalogNumber: { contains: input.q } },
                { brand: { contains: input.q } },
              ],
            }
          : {}),
      },
      ...(input.stockOnly === '1'
        ? { OR: [{ actualQuantity: { gt: 0 } }, { batches: { some: {} } }] }
        : {}),
    };

    const [brands, discountTemplates, recentBatches, inventoryRows] = await Promise.all([
      tx.brand.findMany({
        where: brandWhere,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 250,
        select: {
          id: true,
          name: true,
          isActive: true,
          defaultDiscountRate: true,
          supplierQuoteRequiredAbove: true,
          updatedAt: true,
          _count: { select: { products: { where: { deletedAt: null } } } },
        },
      }),
      tx.discountTemplate.findMany({
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        take: 100,
        select: {
          id: true,
          name: true,
          discountRate: true,
          brandDiscounts: true,
          description: true,
          updatedAt: true,
        },
      }),
      tx.pricingAdjustmentBatch.findMany({
        orderBy: [...ledgerRecent],
        take: 25,
        select: {
          id: true,
          mode: true,
          status: true,
          appliedItems: true,
          rolledBackItems: true,
          createdAt: true,
        },
      }),
      tx.inventoryAccount.findMany({
        ...ledgerTake(input),
        where: inventoryWhere,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          productId: true,
          variantId: true,
          stockMode: true,
          actualQuantity: true,
          availableQuantity: true,
          reservedQuantity: true,
          inboundQuantity: true,
          updatedAt: true,
          product: {
            select: {
              id: true,
              brand: true,
              catalogNumber: true,
              name: true,
              spec: true,
            },
          },
          variant: {
            select: {
              id: true,
              catalogNumber: true,
              spec: true,
            },
          },
          batches: {
            orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }],
            take: 2_001,
            select: {
              id: true,
              batchNumber: true,
              status: true,
              receiptType: true,
              quantity: true,
              reservedQuantity: true,
              expiryDate: true,
              supplierRef: true,
              receivedAt: true,
              updatedAt: true,
            },
          },
        },
      }),
    ]);

    const pagedInventory = ledgerPage(inventoryRows, input);
    if (pagedInventory.rows.some(account => account.batches.length > 2_000)) {
      throw new BrainV2Error(422, 'BRAIN_V2_SOURCE_LIMIT');
    }
    return {
      ...brainV2Privacy('business_sensitive', 'catalog', 'commercial_pricing', 'inventory'),
      brands: brands.map(brand => ({
        id: brand.id,
        name: brand.name,
        defaultDiscountRate: brand.defaultDiscountRate,
        supplierQuoteRequiredAbove: brand.supplierQuoteRequiredAbove,
        subBrands: getBrandSubBrands(brand.name),
        productCount: brand._count.products,
        expectedVersion: brainV2BrandPricingVersion(brand),
      })),
      discountTemplates: discountTemplates.map(template => ({
        id: template.id,
        name: template.name,
        discountRate: template.discountRate,
        brandDiscounts: template.brandDiscounts,
        description: template.description,
        updatedAt: template.updatedAt.toISOString(),
      })),
      recentBatches: recentBatches.map(batch => ({
        id: batch.id,
        mode: batch.mode,
        status: batch.status,
        appliedItems: batch.appliedItems,
        rolledBackItems: batch.rolledBackItems,
        createdAt: batch.createdAt.toISOString(),
      })),
      inventoryAccounts: {
        ...pagedInventory,
        rows: pagedInventory.rows.map(account => ({
          id: account.id,
          productId: account.productId,
          variantId: account.variantId,
          brand: account.product.brand,
          catalogNumber: account.variant?.catalogNumber ?? account.product.catalogNumber,
          productName: account.product.name,
          spec: account.variant?.spec ?? account.product.spec,
          stockMode: account.stockMode,
          actualQuantity: account.actualQuantity,
          availableQuantity: account.availableQuantity,
          reservedQuantity: account.reservedQuantity,
          inboundQuantity: account.inboundQuantity,
          expectedVersion: hashInventoryAccountSnapshot(
            account.productId,
            account.variantId,
            account,
            account.batches,
          ),
          batchesHasMore: account.batches.length > 100,
          batches: account.batches.slice(0, 100).map(batch => ({
            id: batch.id,
            batchNumber: batch.batchNumber,
            status: batch.status,
            receiptType: batch.receiptType,
            quantity: batch.quantity,
            reservedQuantity: batch.reservedQuantity,
            expiryDate: batch.expiryDate?.toISOString() ?? null,
            supplierRef: batch.supplierRef,
            receivedAt: batch.receivedAt.toISOString(),
          })),
        })),
      },
      ...(input.includeTaxonomy !== '0'
        ? {
            taxonomy: {
              categories: productCategories,
              attributeFacets: PRODUCT_ATTRIBUTE_FACET_REGISTRY,
              clonalityValues: [...CANONICAL_CLONALITY_VALUES],
              canonicalApplications: [...CANONICAL_APPLICATION_TOKENS],
            },
          }
        : {}),
    };
  });
}
