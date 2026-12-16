import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProductListRow from '@/components/ProductListRow';
import type { Product } from '@/types/Product';
import { mergeCartProductItems, type ProductCartItem } from '@/context/CartContext';
import { resolveUnifiedPricingIdentities, type UnifiedPricingClient } from '@/lib/unified-pricing-snapshot';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock('@/context/CartContext', async () => {
  const actual = await vi.importActual<typeof import('@/context/CartContext')>('@/context/CartContext');
  return {
    ...actual,
    useCart: () => ({
      addItem: vi.fn(),
      removeItem: vi.fn(),
      isInCart: vi.fn(() => false),
      addQuickOrderItem: vi.fn(),
      items: [],
      totalItems: 0,
      updateQuantity: vi.fn(),
      clearCart: vi.fn(),
      clearQuickOrderItems: vi.fn(),
      forceSync: vi.fn(),
      getCartHistory: vi.fn(() => []),
    }),
  };
});

describe('ProductListRow variant selection', () => {
  afterEach(() => {
    cleanup();
  });

  it('prices the product row owning the second independently stocked size', async () => {
    const display = { salePrice: 9.37, showGuestDiscount: false, isPromo: false, hasPrice: true };
    const product: Product = { id: 'SYNTH-OWNER-A', brand: 'Synthetic brand', name: 'Synthetic packages',
      catalogNumber: 'SYNTH-PACK-A', inStock: true, displayPrice: display,
      variants: ['A', 'B'].map((suffix) => ({ productId: `SYNTH-OWNER-${suffix}`, catalogNumber: `SYNTH-PACK-${suffix}`,
        spec: `Size ${suffix}`, price: display.salePrice, displayPrice: display })) };
    const add = vi.fn();
    render(<ProductListRow product={product} isInCart={() => false} onAddToCart={add} onRemoveFromCart={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /订购/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Size B/ }));
    fireEvent.click(screen.getByRole('button', { name: /加入购物车/ }));
    const [cartItem] = mergeCartProductItems([{ product: add.mock.calls[0][0], quantity: 1 }]) as ProductCartItem[];
    const selected = cartItem.product;
    expect(selected).toMatchObject({ id: 'SYNTH-OWNER-B', catalogNumber: 'SYNTH-PACK-B' });
    expect(selected.variantId).toBeUndefined();
    const rows = product.variants!.map((option) => ({ ...product, ...option, id: option.productId,
      variants: [], deletedAt: null, hazardous: false, pricingMode: 'fixed', stockQuantity: 5 }));
    const client = { product: { findMany: vi.fn().mockResolvedValue(rows) } } as unknown as UnifiedPricingClient;
    const identity = await resolveUnifiedPricingIdentities(client, { lines: [{ productId: selected.id, variantId: null,
      brand: selected.brand, catalogNumber: selected.catalogNumber, quantity: cartItem.quantity }] });
    expect(identity.items[0]).toMatchObject({ productId: 'SYNTH-OWNER-B', variantId: null, catalogNumber: 'SYNTH-PACK-B' });
  });

  it('opens a selection dialog instead of adding a default variant', () => {
    const product: Product = {
      id: 'db-product-id',
      brand: 'Abcepta',
      catalogNumber: 'AM1981a',
      name: 'Test antibody',
      price: 1250,
      displayPrice: { salePrice: 1250, showGuestDiscount: false, isPromo: false, hasPrice: true },
      spec: '50 µl',
      inStock: true,
      variants: [
        { id: 'v-50', catalogNumber: 'AM1981a', spec: '50 µl', price: 1250, displayPrice: { salePrice: 1250, showGuestDiscount: false, isPromo: false, hasPrice: true } },
        { id: 'v-100', catalogNumber: 'AM1981a', spec: '100 µl', price: 2050, displayPrice: { salePrice: 2050, showGuestDiscount: false, isPromo: false, hasPrice: true } },
      ],
    };
    const onAddToCart = vi.fn();
    const onRemoveFromCart = vi.fn();

    render(
      <ProductListRow
        product={product}
        onAddToCart={onAddToCart}
        onRemoveFromCart={onRemoveFromCart}
        isInCart={() => false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /订购/ }));
    expect(onAddToCart).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: product.name })).toBeTruthy();

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios[0].getAttribute('name')).toBe(radios[1].getAttribute('name'));
    const secondVariant = screen.getByRole('radio', { name: /100 µl/ });
    const confirm = screen.getByRole('button', { name: /加入购物车/ });
    expect(confirm).toBeDisabled();
    fireEvent.click(secondVariant);
    expect(secondVariant).toBeChecked();
    fireEvent.click(confirm);

    expect(onAddToCart).toHaveBeenCalledWith(
      expect.objectContaining({
        variantId: 'v-100',
        catalogNumber: 'AM1981a',
        spec: '100 µl',
        price: 2050,
        displayPrice: { salePrice: 2050, showGuestDiscount: false, isPromo: false, hasPrice: true },
      }),
    );
  });
});
