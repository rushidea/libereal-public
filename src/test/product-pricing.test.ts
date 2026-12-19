import { describe, expect, it } from 'vitest';
import { getEffectiveProductPrice, getProductDisplayPrice, isFormalMemberUser, isPricedProduct } from '@/lib/product-pricing';
import { sanitizeProductsWithVariants } from '@/lib/product-display';
describe('generic product pricing helpers', () => {
 it('uses a positive promotional price when present', () => { expect(getEffectiveProductPrice({ price: 10, promotionalPrice: 8 })).toBe(8); });
 it('falls back to catalog price and then server display price', () => { expect(getEffectiveProductPrice({ price: 12, promotionalPrice: 0 })).toBe(12); expect(getEffectiveProductPrice({ displayPrice: { salePrice: 9, showGuestDiscount: false, isPromo: false, hasPrice: true } })).toBe(9); });
 it('treats missing or zero price as inquiry-only', () => { expect(isPricedProduct({ price: 0 })).toBe(false); });
 it('shows promotion price and reference price generically', () => { expect(getProductDisplayPrice({ price: 10, promotionalPrice: 8, originalPrice: 12 })).toMatchObject({ salePrice: 8, strikethroughPrice: 12, isPromo: true }); });
 it('hides display price when pricingMode is inquiry even with price or promotionalPrice', () => {
  expect(getProductDisplayPrice({ price: 100, promotionalPrice: 80, originalPrice: 120, pricingMode: 'inquiry' })).toEqual({
   salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false,
  });
 });
 it('exposes variant catalog price to guests when originalPrice is available, member/promo prices only to formal members, and hides protected-brand prices for all audiences', () => {
  const promoVariantProduct = {
   id: 'pv-1', brand: 'Generic', pricingMode: 'fixed', price: 0, promotionalPrice: 0,
   variants: [
    { id: 'v-1', catalogNumber: 'PV-1', spec: '100uL', price: 0, promotionalPrice: 500, originalPrice: 900 },
    { id: 'v-2', catalogNumber: 'PV-2', spec: '200uL', price: 700, promotionalPrice: null, originalPrice: 1000 },
    { id: 'v-3', catalogNumber: 'PV-3', spec: '500uL', price: 1200, promotionalPrice: null, originalPrice: null },
   ],
  };
  const memberView = sanitizeProductsWithVariants([promoVariantProduct], true)[0];
  expect(memberView.displayPrice).toMatchObject({ hasPrice: true, salePrice: 500 });
  expect(memberView.variants?.[0]).toMatchObject({ price: 500, displayPrice: { hasPrice: true, salePrice: 500, strikethroughPrice: 900, isPromo: true } });
  expect(memberView.variants?.[1]).toMatchObject({ price: 700, displayPrice: { hasPrice: true, salePrice: 700, strikethroughPrice: 1000, isPromo: false } });

  const guestView = sanitizeProductsWithVariants([promoVariantProduct], false)[0];
  expect(guestView.variants?.[0]).not.toHaveProperty('price');
  expect(guestView.variants?.[0]).not.toHaveProperty('catalogReferenceCents');
  expect(guestView.variants?.[0]?.displayPrice).toEqual({ salePrice: 900, showGuestDiscount: false, isPromo: false, hasPrice: true });
  expect(guestView.variants?.[1]).not.toHaveProperty('price');
  expect(guestView.variants?.[1]?.displayPrice).toEqual({ salePrice: 1000, showGuestDiscount: false, isPromo: false, hasPrice: true });
  expect(guestView.variants?.[2]).not.toHaveProperty('displayPrice');

  const protectedBrands = { ids: new Set(['brand-prot']), names: new Set(['Protected Brand']) };
  const protectedView = sanitizeProductsWithVariants([{
   id: 'pb-1', brand: 'Protected Brand', brandRecordId: 'brand-prot', pricingMode: 'fixed', price: 100, promotionalPrice: 80,
   variants: [{ id: 'v-pb', catalogNumber: 'PB-1', spec: '50uL', price: 100, originalPrice: 150 }],
  }], true, protectedBrands)[0];
  expect(protectedView.displayPrice).toEqual({ salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false });
  expect(protectedView.variants?.[0]).toMatchObject({ displayPrice: { salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false } });
 });
 it('displays brand default discount and promo prices for priced SKUs while hiding quote-gated and unpriced SKUs', () => {
  const policySet = {
   ids: new Set(['brand-default', 'brand-gated', 'brand-inactive']),
   names: new Set(['Default Brand', 'Gated Brand', 'Inactive Brand']),
   byId: new Map([
    ['brand-default', { id: 'brand-default', name: 'Default Brand', isActive: true, defaultDiscountRate: 0.7, supplierQuoteRequiredAbove: null }],
    ['brand-gated', { id: 'brand-gated', name: 'Gated Brand', isActive: true, defaultDiscountRate: 0.7, supplierQuoteRequiredAbove: 80 }],
    ['brand-inactive', { id: 'brand-inactive', name: 'Inactive Brand', isActive: false, defaultDiscountRate: 0.7, supplierQuoteRequiredAbove: null }],
   ]),
   byName: new Map([
    ['Default Brand', { id: 'brand-default', name: 'Default Brand', isActive: true, defaultDiscountRate: 0.7, supplierQuoteRequiredAbove: null }],
    ['Gated Brand', { id: 'brand-gated', name: 'Gated Brand', isActive: true, defaultDiscountRate: 0.7, supplierQuoteRequiredAbove: 80 }],
    ['Inactive Brand', { id: 'brand-inactive', name: 'Inactive Brand', isActive: false, defaultDiscountRate: 0.7, supplierQuoteRequiredAbove: null }],
   ]),
  };
  const items = sanitizeProductsWithVariants([
   { id: 'd1', brand: 'Default Brand', brandRecordId: 'brand-default', pricingMode: 'fixed', price: 0, originalPrice: 100, promotionalPrice: null },
   { id: 'd2', brand: 'Default Brand', brandRecordId: 'brand-default', pricingMode: 'fixed', price: 70, originalPrice: 100, promotionalPrice: 50 },
   { id: 'd3', brand: 'Default Brand', brandRecordId: 'brand-default', pricingMode: 'fixed', price: 0, originalPrice: 0, promotionalPrice: null },
   { id: 'g1', brand: 'Gated Brand', brandRecordId: 'brand-gated', pricingMode: 'fixed', price: 70, originalPrice: 100, promotionalPrice: 50 },
   { id: 'i1', brand: 'Inactive Brand', brandRecordId: 'brand-inactive', pricingMode: 'fixed', price: 70, originalPrice: 100, promotionalPrice: 50 },
  ], false, policySet);
  expect(items[0].displayPrice).toMatchObject({ salePrice: 70, strikethroughPrice: 100, isPromo: false, hasPrice: true });
  expect(items[0].catalogReferenceCents).toBe(10000);
  expect(items[1].displayPrice).toMatchObject({ salePrice: 50, strikethroughPrice: 100, isPromo: true, hasPrice: true });
  expect(items[2].displayPrice).toEqual({ salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false });
  expect(items[3].displayPrice).toEqual({ salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false });
  expect(items[4].displayPrice).toEqual({ salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false });
 });
});
describe('formal member eligibility', () => { it('requires approval and no disqualifying status', () => { expect(isFormalMemberUser({ approvalStatus: 'approved', isNewUser: false, isFrozen: false, isBlacklisted: false })).toBe(true); expect(isFormalMemberUser({ approvalStatus: 'approved', isNewUser: true })).toBe(false); }); });
