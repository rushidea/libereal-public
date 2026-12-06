import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import MobileCartButton from '@/components/mobile/MobileCartButton';
import { getCartItemKey, type ProductCartItem } from '@/context/CartContext';

const cart = vi.hoisted(() => ({ updateQuantity: vi.fn(), removeItem: vi.fn() }));

vi.mock('@/context/CartContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/context/CartContext')>()),
  useCart: () => ({ ...cart, items: [regular, addon], totalItems: 3 }),
}));

const regular: ProductCartItem = {
  product: { id: 'product-1', name: 'Test product', brand: 'Example', catalogNumber: 'DEMO-1', inStock: true },
  quantity: 1,
};
const addon: ProductCartItem = {
  ...regular,
  quantity: 2,
  addon: { ruleId: 'demo-addon', addonPrice: 12 },
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('edits the add-on row without targeting a regular row for the same product', () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  render(<MobileCartButton />);
  fireEvent.click(screen.getByRole('button', { name: '购物车' }));

  const popup = within(screen.getByRole('dialog', { name: '购物车' }));
  const addOnKey = getCartItemKey(addon);
  expect(addOnKey).not.toBe(getCartItemKey(regular));

  fireEvent.click(popup.getAllByRole('button', { name: '减少数量' })[1]);
  fireEvent.click(popup.getAllByRole('button', { name: '增加数量' })[1]);
  fireEvent.click(popup.getAllByRole('button', { name: '移除商品' })[1]);
  expect(cart.updateQuantity.mock.calls).toEqual([[addOnKey, 1], [addOnKey, 3]]);
  expect(cart.removeItem.mock.calls).toEqual([[addOnKey]]);
});
