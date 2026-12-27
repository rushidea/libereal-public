import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CartPage from '@/app/cart/page';
import CartPopover from '@/components/CartPopover';
import MobileCartButton from '@/components/mobile/MobileCartButton';
import ProductCard from '@/components/ProductCard';
import VariantSelectModal from '@/components/VariantSelectModal';
import InquiryAuthGate from '@/components/inquiry/InquiryAuthGate';
import { CartProvider, getCartItemKey, useCart, type CartItem, type QuickOrderItem } from '@/context/CartContext';
import { ToastProvider } from '@/context/ToastContext';
import { WishlistProvider } from '@/context/WishlistContext';
import type { Product, ProductVariant } from '@/types/Product';

const session = vi.hoisted(() => ({
  current: { data: null, status: 'unauthenticated' } as {
    data: { user: { id: string } } | null;
    status: string;
  },
}));

const actions = vi.hoisted(() => ({ addQuickOrderItem: vi.fn(), clearCart: vi.fn() }));
const clearConfirmCallbacks = vi.hoisted(() => new Array<() => void>());
const previewFixture = vi.hoisted(() => ({ addonOption: false }));
vi.mock('@/components/ui/ConfirmDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/ConfirmDialog')>();
  return {
    ...actual,
    ConfirmDialog: (props: Parameters<typeof actual.ConfirmDialog>[0]) => {
      if (props.open) clearConfirmCallbacks.push(props.onConfirm);
      return <actual.ConfirmDialog {...props} />;
    },
  };
});
vi.mock('@/context/CartContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/context/CartContext')>();
  return {
    ...actual,
    useCart: () => {
      const cart = actual.useCart();
      return {
        ...cart,
        addQuickOrderItem: (payload: Omit<QuickOrderItem, 'isQuickOrder' | 'quickId'>) => {
          actions.addQuickOrderItem(payload);
          cart.addQuickOrderItem(payload);
        },
        clearCart: () => { actions.clearCart(); cart.clearCart(); },
      };
    },
  };
});
vi.mock('next-auth/react', () => ({ useSession: () => session.current }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/context/CompareContext', () => ({
  useCompare: () => ({ isInCompare: () => false, addToCompare: vi.fn() }),
}));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/WhyChooseUs', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
vi.mock('@/components/promotions/CartPromotionPanel', () => ({ default: () => null }));
vi.mock('@/components/promotions/useLocalCartPromotion', () => ({
  useLocalCartPromotion: () => ({
    isReferenceEstimate: true,
    loading: false,
    viewKey: 'synthetic-quote',
    lineDiscounts: {},
    linePromotionLabels: {},
    discountTotal: 0,
    evals: [],
    issues: [],
    adjustments: [],
    statuses: [],
    appliedGroups: [],
    linePromotions: [],
    progressHints: [],
    skuStatuses: [],
    unavailableItems: [],
    referenceSubtotalCents: 0,
    referenceDiscountCents: 0,
    referenceTotalCents: 0,
    retry: vi.fn(),
    qualifications: previewFixture.addonOption ? [{
      ruleId: 'synthetic-addon',
      lifecycle: 'active',
      status: 'qualified',
      issues: [],
      options: [{ catalogNumber: 'SAMPLE-1', quantity: 2 }],
    }] : undefined,
  }),
}));

const product: Product = {
  id: 'synthetic-cart-1',
  variantId: 'synthetic-package-1',
  name: 'Synthetic packaged item',
  brand: 'Sample',
  catalogNumber: 'SAMPLE-1',
  spec: 'Example pack',
  inStock: true,
  displayPrice: { salePrice: 14, hasPrice: true, isPromo: false, showGuestDiscount: false },
};
const regular: CartItem = { product, quantity: 7 };
const addon: CartItem = { product, quantity: 2, addon: { ruleId: 'synthetic-addon', addonPrice: 3 } };
const quick: QuickOrderItem = {
  quickId: 'synthetic-quick-id',
  isQuickOrder: true,
  name: 'Synthetic inquiry item',
  brand: 'Sample',
  catalogNumber: 'SAMPLE-Q',
  unit: '盒',
  quantity: 4,
};
const { name, brand, catalogNumber, unit, quantity } = quick;
const quickPayload = { name, brand, catalogNumber, unit, quantity };

function CartState() {
  const cart = useCart();
  return <>
    <output data-testid="cart-rows">{JSON.stringify(cart.items)}</output>
    <button type="button" onClick={() => { cart.addItem(product); cart.updateQuantity(getCartItemKey(regular), 3); }}>重新加入合成商品</button>
    <button type="button" onClick={() => cart.removeItem(getCartItemKey(regular))}>另一个控件移除合成商品</button>
  </>;
}

function Providers({ children, withToast = true }: { children: ReactNode; withToast?: boolean }) {
  const content = <CartProvider><WishlistProvider>{children}<CartState /></WishlistProvider></CartProvider>;
  return withToast ? <ToastProvider>{content}</ToastProvider> : content;
}

function cartRows(): CartItem[] {
  return JSON.parse(screen.getByTestId('cart-rows').textContent ?? '[]') as CartItem[];
}

function placeInCart(...items: CartItem[]) {
  localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(items));
}

function openDesktopCart() {
  fireEvent.click(screen.getByRole('button', { name: /购物车/ }));
}

function renderWishlist() {
  localStorage.setItem('libereal_wishlist', JSON.stringify([product]));
  return <Providers>
    <ProductCard product={product} onAddToCart={vi.fn()} onRemoveFromCart={vi.fn()} isInCart={false} />
  </Providers>;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  clearConfirmCallbacks.length = 0;
  previewFixture.addonOption = false;
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  session.current = { data: null, status: 'unauthenticated' };
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })));
});

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const cartSurfaces = [
  {
    name: '桌面浮层',
    Component: CartPopover,
    open: () => {
      openDesktopCart();
      return within(screen.getByRole('region', { name: '购物车预览' }));
    },
  },
  {
    name: '移动端抽屉',
    Component: MobileCartButton,
    open: () => {
      fireEvent.click(screen.getByRole('button', { name: '购物车' }));
      return within(screen.getByRole('dialog', { name: '购物车' }));
    },
  },
  { name: '购物车页', Component: CartPage, open: () => screen },
];

describe('购物车撤销', () => {
  describe.each(cartSurfaces)('$name 数量减到零', ({ Component, open }) => {
    it('先正常减量，最后一件才提供撤销，并恢复被移除的数量', () => {
      placeInCart({ ...regular, quantity: 2 });
      render(<Providers><Component /></Providers>);
      const surface = open();
      fireEvent.click(surface.getByRole('button', { name: '减少数量' }));
      expect(cartRows()).toEqual([{ ...regular, quantity: 1 }]);
      expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();

      fireEvent.click(surface.getByRole('button', { name: '减少数量' }));
      expect(cartRows()).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: '撤销' }));
      expect(cartRows()).toEqual([{ ...regular, quantity: 1 }]);
    });

    it('移除最后一件待询价商品，撤销保持原字段并生成新标识', () => {
      placeInCart({ ...quick, quantity: 1 });
      render(<Providers><Component /></Providers>);
      const surface = open();
      fireEvent.click(surface.getByRole('button', { name: '减少数量' }));
      expect(cartRows()).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: '撤销' }));
      expect(actions.addQuickOrderItem.mock.calls).toEqual([[{ ...quickPayload, quantity: 1 }]]);
      expect(getCartItemKey(cartRows()[0])).not.toEqual(quick.quickId);
    });
  });

  it.each([cartSurfaces[0], cartSurfaces[2]])('$name 从最后一个换购包装减到零时不提供撤销', ({ Component, open }) => {
    previewFixture.addonOption = true;
    placeInCart(addon);
    render(<Providers><Component /></Providers>);
    fireEvent.click(open().getByRole('button', { name: '减少数量' }));
    expect(cartRows()).toEqual([]);
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
  });

  it('无提示提供者时，最后一件仍直接移除', () => {
    placeInCart({ ...regular, quantity: 1 });
    render(<Providers withToast={false}><CartPopover /></Providers>);
    openDesktopCart();
    fireEvent.click(screen.getByRole('button', { name: '减少数量' }));
    expect(cartRows()).toEqual([]);
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
  });

  it('原规格和数量在五秒内可恢复，且只能恢复一次', () => {
    placeInCart(regular);
    render(<Providers><CartPopover /></Providers>);
    openDesktopCart();
    fireEvent.click(screen.getByRole('button', { name: '移除商品' }));
    expect(cartRows()).toEqual([]);
    act(() => vi.advanceTimersByTime(4999));
    const undo = screen.getByRole('button', { name: '撤销' });
    fireEvent.click(undo);
    fireEvent.click(undo);
    expect(cartRows()).toEqual([regular]);
  });

  it('移动端在抽屉的焦点范围内撤销，询价行重新生成标识且保持原字段', () => {
    placeInCart(quick);
    render(<Providers><MobileCartButton /></Providers>);
    fireEvent.click(screen.getByRole('button', { name: '购物车' }));
    const drawer = within(screen.getByRole('dialog', { name: '购物车' }));
    fireEvent.click(drawer.getByRole('button', { name: '移除商品' }));
    expect(cartRows()).toEqual([]);
    const undo = drawer.getByRole('button', { name: '撤销' });
    undo.focus();
    expect(undo).toHaveFocus();
    fireEvent.click(undo);
    expect(cartRows()).toEqual([{ ...quickPayload, isQuickOrder: true, quickId: expect.any(String) }]);
    expect(getCartItemKey(cartRows()[0])).not.toEqual(quick.quickId);
    expect(actions.addQuickOrderItem.mock.calls).toEqual([[quickPayload]]);
  });

  it('五秒到期后不会恢复商品', () => {
    placeInCart(regular);
    render(<Providers><CartPopover /></Providers>);
    openDesktopCart();
    fireEvent.click(screen.getByRole('button', { name: '移除商品' }));
    const undo = screen.getByRole('button', { name: '撤销' });
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
    fireEvent.click(undo);
    expect(cartRows()).toEqual([]);
  });

  it('跳过换购撤销并保留同一规格的普通行', () => {
    placeInCart(regular, addon);
    render(<Providers><CartPopover /></Providers>);
    openDesktopCart();
    fireEvent.click(screen.getAllByRole('button', { name: '移除商品' })[1]);
    expect(cartRows()).toEqual([regular]);
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
  });

  it('重新加入同键商品使旧撤销失效，保留新数量', () => {
    placeInCart(regular);
    render(<Providers><CartPopover /></Providers>);
    openDesktopCart();
    fireEvent.click(screen.getByRole('button', { name: '移除商品' }));
    fireEvent.click(screen.getByRole('button', { name: '重新加入合成商品' }));
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(cartRows()).toEqual([{ ...regular, quantity: 3 }]);
  });

  it('已观察到的同键重新加入使旧撤销永久失效', () => {
    placeInCart(regular);
    render(<Providers><CartPopover /></Providers>);
    openDesktopCart();
    fireEvent.click(screen.getByRole('button', { name: '移除商品' }));
    fireEvent.click(screen.getByRole('button', { name: '重新加入合成商品' }));
    fireEvent.click(screen.getByRole('button', { name: '另一个控件移除合成商品' }));
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(cartRows()).toEqual([]);
  });

  it('切换账号后旧撤销不写入购物车', () => {
    placeInCart(regular);
    const view = render(<Providers><CartPopover /></Providers>);
    openDesktopCart();
    fireEvent.click(screen.getByRole('button', { name: '移除商品' }));
    session.current = { data: { user: { id: 'synthetic-other-account' } }, status: 'authenticated' };
    view.rerender(<Providers><CartPopover /></Providers>);
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(cartRows()).toEqual([]);
  });

  it('桌面购物车关闭动画期间退出焦点范围并还原触发按钮焦点', () => {
    placeInCart(quick);
    render(<Providers><CartPopover /></Providers>);
    openDesktopCart();
    const panel = screen.getByRole('region', { name: '购物车预览' });
    const remove = within(panel).getByRole('button', { name: '移除商品' });
    remove.focus();
    fireEvent.keyDown(remove, { key: 'Escape' });
    expect(screen.getByRole('button', { name: '购物车' })).toHaveFocus();
    expect(panel).toHaveAttribute('inert');
    expect(screen.queryByRole('region', { name: '购物车预览' })).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(180));
    expect(panel).not.toBeInTheDocument();
  });

  it('无提示提供者仍可正常移除', () => {
    placeInCart(regular);
    render(<Providers withToast={false}><CartPopover /></Providers>);
    openDesktopCart();
    fireEvent.click(screen.getByRole('button', { name: '移除商品' }));
    expect(cartRows()).toEqual([]);
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
  });

  it('购物车页移除最后一行仍可通过撤销恢复', () => {
    placeInCart(quick);
    render(<Providers><CartPage /></Providers>);
    fireEvent.click(screen.getByRole('button', { name: '移除 Synthetic inquiry item' }));
    expect(cartRows()).toEqual([]);
    expect(screen.getByRole('heading', { name: '购物车是空的' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(cartRows()).toEqual([{ ...quickPayload, isQuickOrder: true, quickId: expect.any(String) }]);
  });

  it('购物车页未定价普通商品也可在减到零后撤销', () => {
    const unpriced = { product: { ...product, displayPrice: undefined }, quantity: 1 };
    placeInCart(unpriced);
    render(<Providers><CartPage /></Providers>);
    fireEvent.click(screen.getByRole('button', { name: '减少数量' }));
    expect(cartRows()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(cartRows()).toEqual([unpriced]);
  });

  it('清空对话框默认聚焦取消，取消保留条目，只有确认才清空', () => {
    placeInCart(quick, regular);
    render(<Providers><CartPage /></Providers>);
    const clear = screen.getByRole('button', { name: '清空购物车' });
    fireEvent.click(clear);
    const dialog = screen.getByRole('dialog', { name: '清空购物车？' });
    const cancel = within(dialog).getByRole('button', { name: '取消' });
    expect(cancel).toHaveFocus();
    fireEvent.click(cancel);
    expect(cartRows()).toEqual([quick, regular]);
    expect(actions.clearCart).not.toHaveBeenCalled();

    fireEvent.click(clear);
    const confirm = within(screen.getByRole('dialog', { name: '清空购物车？' })).getByRole('button', { name: '清空购物车' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(cartRows()).toEqual([]);
    expect(actions.clearCart).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: '清空购物车？' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
  });

  it('切换账号使清空确认失效，即使旧回调之后仍被调用', () => {
    placeInCart(regular);
    session.current = { data: { user: { id: 'synthetic-viewer-a' } }, status: 'authenticated' };
    const view = render(<Providers><CartPage /></Providers>);
    fireEvent.click(screen.getByRole('button', { name: '清空购物车' }));
    expect(screen.getByRole('dialog', { name: '清空购物车？' })).toBeInTheDocument();
    const staleConfirm = clearConfirmCallbacks.at(-1)!;

    session.current = { data: { user: { id: 'synthetic-viewer-b' } }, status: 'authenticated' };
    view.rerender(<Providers><CartPage /></Providers>);
    expect(screen.queryByRole('dialog', { name: '清空购物车？' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新加入合成商品' }));
    act(staleConfirm);
    expect(actions.clearCart).not.toHaveBeenCalled();
    expect(cartRows()).toEqual([{ ...regular, quantity: 3 }]);
  });

  it('购物车同步为空后再出现新条目，旧清空确认不会恢复或清除新条目', () => {
    placeInCart(regular);
    render(<Providers><CartPage /></Providers>);
    fireEvent.click(screen.getByRole('button', { name: '清空购物车' }));
    const staleConfirm = clearConfirmCallbacks.at(-1)!;
    expect(staleConfirm).toBeTypeOf('function');

    fireEvent.click(screen.getByRole('button', { name: '另一个控件移除合成商品' }));
    expect(cartRows()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: '重新加入合成商品' }));
    expect(screen.queryByRole('dialog', { name: '清空购物车？' })).not.toBeInTheDocument();
    act(staleConfirm);
    expect(actions.clearCart).not.toHaveBeenCalled();
    expect(cartRows()).toEqual([{ ...regular, quantity: 3 }]);
  });
});

describe('心愿单撤销', () => {
  it('保留原移除操作，撤销后恢复收藏', async () => {
    render(renderWishlist());
    fireEvent.click(screen.getByRole('button', { name: '移除心愿单' }));
    expect(screen.getByRole('button', { name: '加入心愿单' })).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '撤销' })); });
    expect(screen.getByRole('button', { name: '移除心愿单' })).toBeInTheDocument();
  });

  it('手动重新收藏后旧撤销不会把该商品移除', async () => {
    render(renderWishlist());
    fireEvent.click(screen.getByRole('button', { name: '移除心愿单' }));
    fireEvent.click(screen.getByRole('button', { name: '加入心愿单' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '撤销' })); });
    expect(screen.getByRole('button', { name: '移除心愿单' })).toBeInTheDocument();
  });
});

describe('规格选择和询价登录弹窗', () => {
  it('规格选择保留提交数据、关闭后还原焦点与客服入口', async () => {
    const variant: ProductVariant = {
      id: 'synthetic-variant-2',
      catalogNumber: 'SAMPLE-2',
      spec: 'Synthetic second package',
      price: 14,
      inStock: true,
    };
    const confirm = vi.fn();
    function VariantExample() {
      const [open, setOpen] = useState(false);
      return <>
        <button type="button" onClick={() => setOpen(true)}>打开规格选择</button>
        {open && <VariantSelectModal product={product} variants={[variant]} onClose={() => setOpen(false)}
          onConfirm={(row) => { confirm(row); setOpen(false); }} />}
      </>;
    }
    render(<VariantExample />);
    const trigger = screen.getByRole('button', { name: '打开规格选择' });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = within(screen.getByRole('dialog', { name: product.name }));
    expect(dialog.getByRole('button', { name: '关闭对话框' })).toHaveFocus();
    expect(document.body).toHaveAttribute('data-suppress-support-widget', 'true');
    expect(dialog.getByRole('button', { name: '加入购物车' })).toBeDisabled();
    fireEvent.click(dialog.getByRole('radio', { name: /Synthetic second package/ }));
    await act(async () => { fireEvent.click(dialog.getByRole('button', { name: '加入购物车' })); });
    expect(trigger).toHaveFocus();
    expect(confirm).toHaveBeenCalledWith(variant);
    expect(document.body).not.toHaveAttribute('data-suppress-support-widget');
  });

  it('询价弹窗关闭并解除客服抑制后再打开人工咨询', () => {
    const launcherClicked = vi.fn(() => expect(document.body).not.toHaveAttribute('data-suppress-support-widget'));
    function InquiryExample() {
      const [open, setOpen] = useState(true);
      return <>
        <div data-native-support-widget="true"><button data-support-launcher="true" type="button" onClick={launcherClicked}>合成人工客服入口</button></div>
        {open && <InquiryAuthGate variant="modal" onClose={() => setOpen(false)} />}
      </>;
    }
    render(<InquiryExample />);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '咨询人工' }));
    expect(launcherClicked).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
