import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductCard from '@/components/ProductCard';
import type { Product } from '@/types/Product';

const actions = vi.hoisted(() => ({
  addToCompare: vi.fn(), toggleWishlist: vi.fn(), addQuickOrderItem: vi.fn(), push: vi.fn(),
  inCompare: false, inWishlist: false,
}));
vi.mock('@/context/CompareContext', () => ({ useCompare: () => ({ addToCompare: actions.addToCompare, isInCompare: () => actions.inCompare }) }));
vi.mock('@/context/WishlistContext', () => ({ useWishlist: () => ({ toggleWishlist: actions.toggleWishlist, isInWishlist: () => actions.inWishlist }) }));
vi.mock('@/context/CartContext', () => ({ useCart: () => ({ addQuickOrderItem: actions.addQuickOrderItem }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: actions.push }) }));
vi.mock('next/link', () => ({ default: ({ children, href, ...props }: ComponentProps<'a'>) => <a href={href} {...props}>{children}</a> }));
vi.mock('@/lib/productImage', () => ({ getCategoryGradient: () => '', getDisplayBrand: () => '', getProductImageAlt: () => '', getProductImageUrl: () => null,
  getFallbackProductImageUrl: () => null }));
vi.mock('@/components/VariantSelectModal', () => ({ default: () => null }));

const product: Product = { id: 'synthetic-product', name: 'Synthetic product', brand: 'Sample', catalogNumber: 'TEST-001', inStock: true,
  displayPrice: { salePrice: 20, hasPrice: true, isPromo: false, showGuestDiscount: false } };

describe('商品卡片操作', () => {
  beforeEach(() => { vi.clearAllMocks(); actions.inCompare = false; actions.inWishlist = false; });
  afterEach(cleanup);

  it('对比、收藏与加入购物车保持单行，按钮文字可见且操作保留', () => {
    const add = vi.fn(); const remove = vi.fn();
    render(<ProductCard product={product} isInCart={false} onAddToCart={add} onRemoveFromCart={remove} />);
    const compare = screen.getByRole('button', { name: '加入对比' });
    const favorite = screen.getByRole('button', { name: '加入心愿单' });
    const cart = screen.getByRole('button', { name: '加入购物车' });
    expect(compare.parentElement).toBe(cart.parentElement);
    expect(cart.parentElement).toHaveClass('flex', 'flex-nowrap', 'items-center', 'gap-1.5');
    for (const button of [compare, favorite]) {
      expect(button).toHaveClass('h-[44px]', 'w-[44px]', 'shrink-0', 'rounded-full', 'sm:h-[36px]', 'sm:w-[36px]');
      expect(button).toHaveAttribute('title');
      expect(button.querySelector('.sr-only')).toBeInTheDocument();
    }
    expect(cart).toHaveClass('flex-1', 'min-w-0', 'whitespace-nowrap', 'h-[44px]', 'sm:h-[36px]', 'text-[length:var(--type-card-button)]');
    expect(within(cart).getByText('加入购物车')).not.toHaveClass('hidden');
    fireEvent.click(compare); fireEvent.click(favorite); fireEvent.click(cart);
    expect(actions.addToCompare).toHaveBeenCalledWith(product);
    expect(actions.toggleWishlist).toHaveBeenCalledWith(product);
    expect(add).toHaveBeenCalledWith(product);
    expect(remove).not.toHaveBeenCalled();
  });

  it('已对比、已收藏和已加入状态仍保留原有操作', () => {
    actions.inCompare = true; actions.inWishlist = true;
    const remove = vi.fn();
    render(<ProductCard product={product} isInCart onAddToCart={vi.fn()} onRemoveFromCart={remove} />);
    const compare = screen.getByRole('button', { name: '已在对比中，点击查看' });
    const favorite = screen.getByRole('button', { name: '移除心愿单' });
    const cart = screen.getByRole('button', { name: '已加入购物车' });
    expect(compare).toHaveAttribute('title', '已在对比中');
    expect(favorite).toHaveAttribute('title', '移除心愿单');
    expect(within(cart).getByText('已加入')).toBeVisible();
    fireEvent.click(compare); fireEvent.click(favorite); fireEvent.click(cart);
    expect(actions.push).toHaveBeenCalledWith('/compare');
    expect(actions.toggleWishlist).toHaveBeenCalledWith(product);
    expect(remove).toHaveBeenCalledWith(product.id);
  });

  it('无价格时可询价，下架或危险品仍不可操作', () => {
    const inquiry = { ...product, displayPrice: undefined };
    const view = render(<ProductCard product={inquiry} isInCart={false} onAddToCart={vi.fn()} onRemoveFromCart={vi.fn()} />);
    const button = screen.getByRole('button', { name: '加入询价清单' });
    expect(within(button).getByText('询价')).toBeVisible();
    fireEvent.click(button);
    expect(actions.addQuickOrderItem).toHaveBeenCalledWith(expect.objectContaining({ catalogNumber: product.catalogNumber, quantity: 1 }));
    expect(actions.push).toHaveBeenCalledWith('/inquiry');
    view.rerender(<ProductCard product={{ ...product, inStock: false }} isInCart={false} onAddToCart={vi.fn()} onRemoveFromCart={vi.fn()} />);
    expect(screen.getByRole('button', { name: '加入购物车' })).toBeDisabled();

    const launcher = document.createElement('button');
    launcher.setAttribute('data-support-launcher', 'true');
    const launcherClick = vi.fn();
    launcher.addEventListener('click', launcherClick);
    const widget = document.createElement('div');
    widget.setAttribute('data-native-support-widget', 'true');
    widget.appendChild(launcher);
    document.body.appendChild(widget);
    try {
      const addHaz = vi.fn();
      actions.addQuickOrderItem.mockClear();
      for (const inStock of [true, false]) {
        view.rerender(<ProductCard product={{ ...product, hazardous: true, inStock }} isInCart={false} onAddToCart={addHaz} onRemoveFromCart={vi.fn()} />);
        expect(screen.getByText('该产品无法订购，请联系客服')).toBeVisible();
        expect(screen.getByText('无法订购')).toBeVisible();
        const supportBtn = screen.getByRole('button', { name: '该产品无法订购，请联系客服' });
        fireEvent.click(supportBtn);
        expect(addHaz).not.toHaveBeenCalled();
        expect(actions.addQuickOrderItem).not.toHaveBeenCalled();
      }
      expect(launcherClick).toHaveBeenCalledTimes(2);
    } finally {
      widget.remove();
    }
  });

  it('活动链接可收缩并保留目的地，收藏与购买按钮仍在同一行', () => {
    const add = vi.fn();
    const label = '非常长的合成活动名称，需要在空间不足时省略';
    render(<ProductCard product={product} isInCart={false} onAddToCart={add} onRemoveFromCart={vi.fn()}
      promotionAction={{ href: '/promotions/synthetic', label }} />);
    const link = screen.getByRole('link', { name: label });
    const favorite = screen.getByRole('button', { name: '加入心愿单' });
    const cart = screen.getByRole('button', { name: '加入购物车' });
    expect(link).toHaveAttribute('href', '/promotions/synthetic');
    expect(link).toHaveAttribute('title', label);
    expect(link).toHaveClass('min-w-0', 'flex-1', 'h-[44px]', 'sm:h-[36px]');
    expect(within(link).getByText(label)).toHaveClass('min-w-0', 'truncate', 'whitespace-nowrap');
    expect(cart).toHaveClass('shrink-0', 'whitespace-nowrap');
    expect(link.parentElement).toBe(cart.parentElement);
    expect(favorite.parentElement).toBe(cart.parentElement);
    expect(cart.parentElement).toHaveClass('flex-nowrap');
    expect(screen.queryByRole('button', { name: '加入对比' })).not.toBeInTheDocument();
    fireEvent.click(favorite); fireEvent.click(cart);
    expect(actions.toggleWishlist).toHaveBeenCalledWith(product);
    expect(add).toHaveBeenCalledWith(product);
  });
});
