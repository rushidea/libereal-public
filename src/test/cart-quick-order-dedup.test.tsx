import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider, useCart } from '@/context/CartContext';
import type { ReactNode } from 'react';

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
}));

vi.mock('@/context/ToastContext', () => ({
  useToast: () => ({ show: vi.fn(), showToast: vi.fn(), addToast: vi.fn() }),
}));

const wrapper = ({ children }: { children: ReactNode }) => <CartProvider>{children}</CartProvider>;

describe('CartContext quick-order SKU deduplication', () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, String(value)); },
      removeItem: (key: string) => { storage.delete(key); },
      clear: () => { storage.clear(); },
    });
  });

  afterEach(() => {
    cleanup();
    storage.clear();
    vi.unstubAllGlobals();
  });

  it('merges quantities when the same brand, catalog number, spec, and unit are added twice', () => {
    const { result } = renderHook(() => useCart(), { wrapper });

    act(() => {
      result.current.addQuickOrderItem({
        name: '35mm细胞培养皿',
        brand: 'Corning',
        catalogNumber: '430165',
        spec: '20个/包 25包/箱',
        quantity: 1,
        unit: '箱',
      });
    });

    act(() => {
      result.current.addQuickOrderItem({
        name: '35mm细胞培养皿',
        brand: 'corning ',
        catalogNumber: '430165',
        spec: '20个/包  25包/箱',
        quantity: 2,
        unit: '箱',
      });
    });

    expect(result.current.items).toHaveLength(1);
    const first = result.current.items[0];
    expect(first.isQuickOrder).toBe(true);
    expect(first.quantity).toBe(3);
  });

  it('keeps distinct specs or units as separate inquiry rows', () => {
    const { result } = renderHook(() => useCart(), { wrapper });

    act(() => {
      result.current.addQuickOrderItem({
        name: '35mm细胞培养皿',
        brand: 'Corning',
        catalogNumber: '430165',
        spec: '20个/包',
        quantity: 1,
        unit: '包',
      });
      result.current.addQuickOrderItem({
        name: '35mm细胞培养皿',
        brand: 'Corning',
        catalogNumber: '430165',
        spec: '20个/包 25包/箱',
        quantity: 1,
        unit: '箱',
      });
    });

    expect(result.current.items).toHaveLength(2);
  });
});
