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
 it('exposes promo-only variant prices only to formal members and hides protected-brand prices for all audiences', () => {
  const promoVariantProduct = {
   id: 'pv-1', brand: 'Generic', pricingMode: 'fixed', price: 0, promotionalPrice: 0,
   variants: [{ id: 'v-1', catalogNumber: 'PV-1', spec: '100uL', price: 0, promotionalPrice: 500, originalPrice: 900 }],
  };
  const memberView = sanitizeProductsWithVariants([promoVariantProduct], true)[0];
  expect(memberView.displayPrice).toMatchObject({ hasPrice: true, salePrice: 500 });
  expect(memberView.variants?.[0]).toMatchObject({ price: 500, displayPrice: { hasPrice: true, salePrice: 500, strikethroughPrice: 900, isPromo: true } });

  const guestView = sanitizeProductsWithVariants([promoVariantProduct], false)[0];
  expect(guestView.variants?.[0]).not.toHaveProperty('displayPrice');

  const protectedBrands = { ids: new Set(['brand-prot']), names: new Set(['Protected Brand']) };
  const protectedView = sanitizeProductsWithVariants([{
   id: 'pb-1', brand: 'Protected Brand', brandRecordId: 'brand-prot', pricingMode: 'fixed', price: 100, promotionalPrice: 80,
   variants: [{ id: 'v-pb', catalogNumber: 'PB-1', spec: '50uL', price: 100 }],
  }], true, protectedBrands)[0];
  expect(protectedView.displayPrice).toEqual({ salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false });
  expect(protectedView.variants?.[0]).toMatchObject({ displayPrice: { salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false } });
 });
});
describe('formal member eligibility', () => { it('requires approval and no disqualifying status', () => { expect(isFormalMemberUser({ approvalStatus: 'approved', isNewUser: false, isFrozen: false, isBlacklisted: false })).toBe(true); expect(isFormalMemberUser({ approvalStatus: 'approved', isNewUser: true })).toBe(false); }); });
