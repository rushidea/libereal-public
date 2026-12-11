import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { CartProvider, useCart } from '@/context/CartContext';
import CartSync from '@/context/CartSync';
import type { Product } from '@/types/Product';

const session = vi.hoisted(() => ({ current: { data: null as { user: { id: string } } | null, status: 'unauthenticated' } }));
vi.mock('next-auth/react', () => ({ useSession: () => session.current }));

const product: Product = { id: 'SYNTH-CART-P', name: 'Synthetic product', brand: 'SYNTH-BRAND',
  catalogNumber: 'SYNTH-SKU', inStock: true, price: 9.37 };
const guestKey = 'libereal_guest_cart';
const accountKey = (id: string) => `libereal_user_cart:${id}`;
const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');
const response = (items: unknown[]) => new Response(JSON.stringify({ items }));
const login = (id: string) => { session.current = { data: { user: { id } }, status: 'authenticated' }; };
function wrapper({ children }: { children: ReactNode }) {
  return <CartProvider><CartSync />{children}</CartProvider>;
}

describe('cart persistence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const disk = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => disk.get(key) ?? null,
      setItem: (key: string, value: string) => disk.set(key, value) });
    session.current = { data: null, status: 'unauthenticated' };
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('saves guest edits before the handler returns and restores them after an immediate page change without a cart API request', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const first = renderHook(useCart, { wrapper });
    act(() => {
      first.result.current.addItem(product);
      expect(stored(guestKey)).toMatchObject([{ product: { id: product.id }, quantity: 1 }]);
      first.result.current.updateQuantity(product.id, 3);
      expect(stored(guestKey)[0].quantity).toBe(3);
    });
    first.unmount();
    const second = renderHook(useCart, { wrapper });
    expect(second.result.current.totalItems).toBe(3);
    await act(async () => {
      await second.result.current.syncFromDb();
      second.result.current.forceSync();
      await vi.advanceTimersByTimeAsync(750);
    });
    act(() => second.result.current.clearCart());
    expect(stored(guestKey)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps authenticated edits ahead of a stale read and submits the latest cart once after the debounce', async () => {
    login('SYNTH-A');
    let completeRead!: (value: Response) => void;
    const fetcher = vi.fn((_url: string, init?: RequestInit) => init?.method === 'PUT'
      ? Promise.resolve(response([])) : new Promise<Response>((resolve) => { completeRead = resolve; }));
    vi.stubGlobal('fetch', fetcher);
    const view = renderHook(useCart, { wrapper });
    act(() => {
      view.result.current.addItem(product);
      view.result.current.updateQuantity(product.id, 4);
      expect(stored(accountKey('SYNTH-A')).items[0].quantity).toBe(4);
    });
    await act(async () => { completeRead(response([{ product, quantity: 7 }])); });
    expect(view.result.current.totalItems).toBe(4);
    const writes = () => fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT');
    expect(writes()).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(writes()[0][1]!.body as string)).toMatchObject({ items: [{ product: { id: product.id }, quantity: 4 }] });
    expect(stored(accountKey('SYNTH-A')).pending).toBeNull();
    expect(stored(guestKey)).toBeNull();
  });

  it('cancels work on identity changes and replays an unsent cart only for its owner', async () => {
    login('SYNTH-A');
    let lateRead!: (value: Response) => void;
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>().mockResolvedValue(response([]));
    fetcher.mockImplementationOnce(() => new Promise<Response>((resolve) => { lateRead = resolve; }));
    vi.stubGlobal('fetch', fetcher);
    const view = renderHook(useCart, { wrapper });
    act(() => view.result.current.addItem(product));
    login('SYNTH-B');
    view.rerender();
    await act(async () => { lateRead(response([{ product, quantity: 8 }])); await vi.advanceTimersByTimeAsync(750); });
    expect(view.result.current.items).toEqual([]);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(0);
    session.current = { data: null, status: 'unauthenticated' };
    view.rerender();
    expect(view.result.current.items).toEqual([]);
    view.unmount();
    login('SYNTH-A');
    const restored = renderHook(useCart, { wrapper });
    await act(async () => {});
    expect(restored.result.current.totalItems).toBe(1);
    const writes = fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT');
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0][1]!.body as string).items).toMatchObject([{ product: { id: product.id }, quantity: 1 }]);
    expect(stored(accountKey('SYNTH-A')).pending).toBeNull();
  });
});
