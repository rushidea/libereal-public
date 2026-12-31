import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextRequest } from 'next/server';
import type { ComponentProps } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductListRow from '@/components/ProductListRow';
import ProductDetailClient from '@/app/products/[id]/ProductDetailClient';
import { PUT as cartPut } from '@/app/api/cart/route';
import { POST as reorderPost } from '@/app/api/orders/[id]/reorder/route';
import type { Product } from '@/types/Product';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

const mocks = vi.hoisted(() => ({
  auth: vi.fn<() => Promise<{ user: { id: string; email?: string; role?: string; sessionId?: string } } | null>>(async () => null),
  push: vi.fn(),
  replace: vi.fn(),
  addItem: vi.fn(),
  addQuickOrderItem: vi.fn(),
  removeItem: vi.fn(),
  suppressWidget: vi.fn(() => vi.fn()),
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/context/CartContext', () => ({
  useCart: () => ({
    addItem: mocks.addItem,
    addQuickOrderItem: mocks.addQuickOrderItem,
    removeItem: mocks.removeItem,
    isInCart: () => false,
    items: [],
  }),
  getProductCartKey: (product: Pick<Product, 'id' | 'brand' | 'catalogNumber' | 'variantId' | 'spec'>) =>
    `${product.brand}:${product.catalogNumber}:${product.variantId ?? ''}:${product.spec ?? ''}`,
}));
vi.mock('@/lib/suppress-support-widget', () => ({
  acquireSupportWidgetSuppression: mocks.suppressWidget,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
}));
vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: ComponentProps<'a'>) => <a href={href} {...props}>{children}</a>,
}));
vi.mock('next/image', () => ({
  default: ({ alt }: { alt?: string }) => <img alt={alt ?? ''} />,
}));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
vi.mock('@/components/Breadcrumb', () => ({ default: () => null }));
vi.mock('@/components/VariantSelectModal', () => ({ default: () => null }));
vi.mock('@/components/price-trace/PriceTraceCode', () => ({ PriceTraceCode: () => null }));
vi.mock('@/components/price-trace/PriceTraceSurface', () => ({ PriceTraceSurface: () => null }));
vi.mock('@/lib/productImage', () => ({
  getCategoryGradient: () => '',
  getDisplayBrand: () => 'Sigma-Aldrich',
  getProductImageAlt: () => '危化品图片',
  getProductImageUrl: () => null,
  getFallbackProductImageUrl: () => null,
  isValidProductImageUrl: () => false,
}));

const hazProduct: Product = {
  id: 'haz-1',
  name: '甲醇（分析纯）',
  brand: 'Sigma-Aldrich',
  catalogNumber: 'HZ-MEOH-500',
  spec: '500 mL',
  category: '化学试剂',
  subcategory: '常规化学试剂',
  inStock: true,
  hazardous: true,
  pricingMode: 'inquiry',
  displayPrice: { salePrice: 0, hasPrice: false, isPromo: false, showGuestDiscount: false },
};

function withSupportLauncher(run: (clicks: ReturnType<typeof vi.fn>) => void) {
  const launcher = document.createElement('button');
  launcher.setAttribute('data-support-launcher', 'true');
  const clicks = vi.fn();
  launcher.addEventListener('click', clicks);
  const widget = document.createElement('div');
  widget.setAttribute('data-native-support-widget', 'true');
  widget.appendChild(launcher);
  document.body.appendChild(widget);
  try {
    run(clicks);
  } finally {
    widget.remove();
  }
}

describe('hazardous product UI & route guards', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    vi.clearAllMocks();
    clearAllTables(getTestDb());
    mocks.auth.mockResolvedValue(null);
  });
  afterEach(cleanup);

  it('ProductListRow shows contact-support CTA and never triggers cart or inquiry for hazardous items', () => {
    withSupportLauncher((clicks) => {
      render(
        <ProductListRow
          product={hazProduct}
          onAddToCart={mocks.addItem}
          onRemoveFromCart={mocks.removeItem}
          isInCart={() => false}
        />,
      );
      expect(screen.getByText('该产品无法订购，请联系客服')).toBeVisible();
      expect(screen.getByText('无法订购')).toBeVisible();
      expect(screen.queryByRole('button', { name: /^(订购|询价)/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /加入购物车|加入询价/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '该产品无法订购，请联系客服' }));
      expect(clicks).toHaveBeenCalledTimes(1);
      expect(mocks.addItem).not.toHaveBeenCalled();
      expect(mocks.addQuickOrderItem).not.toHaveBeenCalled();
    });
  });

  it('ProductDetailClient shows contact-support notice without suppressing the support widget for multi-variant hazardous items', () => {
    const variant: Product = { ...hazProduct, variantId: 'haz-v2', catalogNumber: 'HZ-MEOH-1L', spec: '1 L' };
    withSupportLauncher((clicks) => {
      render(
        <ProductDetailClient
          product={{ ...hazProduct, promotion: true, displayPrice: { salePrice: 120, hasPrice: true, isPromo: true, showGuestDiscount: false } }}
          variants={[variant]}
          related={[]}
        />,
      );
      expect(mocks.suppressWidget).not.toHaveBeenCalled();
      expect(screen.getByTestId('product-hazardous-notice')).toHaveTextContent('该产品无法订购，请联系客服');
      expect(screen.queryByText('促销中')).not.toBeInTheDocument();
      expect(screen.queryByText('限时活动价')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /加入购物车|提交询价/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '该产品无法订购，请联系客服' }));
      expect(clicks).toHaveBeenCalledTimes(1);
      expect(mocks.addItem).not.toHaveBeenCalled();
      expect(mocks.addQuickOrderItem).not.toHaveBeenCalled();
    });
  });

  it('PUT /api/cart rejects hazardous product IDs and accepts ordinary products', async () => {
    const db = getTestDb();
    db.prepare(`INSERT INTO User (id, email, name, role, approvalStatus, isNewUser, isFrozen, isBlacklisted, registrationStage, updatedAt)
      VALUES ('u-cart', 'cart@example.com', '会员', 'customer', 'approved', 0, 0, 0, 'formal', datetime('now'))`).run();
    db.prepare(`INSERT INTO Product (id, catalogNumber, name, brand, price, isListed, hazardous, updatedAt) VALUES
      ('haz-db', 'HZ-DB', '危化试剂', 'Sigma-Aldrich', 100, 1, 1, datetime('now')),
      ('ok-db', 'OK-DB', '普通试剂', 'Sigma-Aldrich', 100, 1, 0, datetime('now'))`).run();
    mocks.auth.mockResolvedValue({ user: { id: 'u-cart', email: 'cart@example.com', role: 'customer' } });

    const hazRes = await cartPut(new NextRequest('http://localhost/api/cart', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Cart-Owner': 'u-cart' },
      body: JSON.stringify({ items: [{ product: { id: 'haz-db', catalogNumber: 'HZ-DB', name: '危化试剂', brand: 'Sigma-Aldrich' }, quantity: 1 }] }),
    }));
    expect(hazRes.status).toBe(400);
    expect(await hazRes.json()).toMatchObject({
      error: '该产品无法订购，请联系客服',
      code: 'HAZARDOUS_PRODUCT_UNAVAILABLE',
    });

    const okRes = await cartPut(new NextRequest('http://localhost/api/cart', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Cart-Owner': 'u-cart' },
      body: JSON.stringify({ items: [{ product: { id: 'ok-db', catalogNumber: 'OK-DB', name: '普通试剂', brand: 'Sigma-Aldrich' }, quantity: 1 }] }),
    }));
    expect(okRes.status).toBe(200);
  });

  it('POST /api/orders/[id]/reorder refuses hazardous products even for formal members', async () => {
    const db = getTestDb();
    db.prepare(`INSERT INTO User (id, email, name, role, approvalStatus, isNewUser, isFrozen, isBlacklisted, registrationStage, updatedAt)
      VALUES ('u-reorder', 'reorder@example.com', '正式会员', 'customer', 'approved', 0, 0, 0, 'formal', datetime('now'))`).run();
    db.prepare(`INSERT INTO Product (id, catalogNumber, name, brand, price, isListed, hazardous, updatedAt)
      VALUES ('haz-ro', 'HZ-RO', '历史危化品', 'Sigma-Aldrich', 100, 1, 1, datetime('now'))`).run();
    db.prepare(`INSERT INTO "Order" (id, email, subtotal, total, status, customerId, owner_scope, createdAt, updatedAt)
      VALUES ('ord-haz', 'reorder@example.com', 100, 100, 'cancelled', 'u-reorder', 'personal', datetime('now'), datetime('now'))`).run();
    db.prepare(`INSERT INTO OrderItem (id, orderId, position, productId, catalogNumber, brand, name, unitPrice, quantity, metadata, updatedAt)
      VALUES ('oi-haz', 'ord-haz', 0, 'haz-ro', 'HZ-RO', 'Sigma-Aldrich', '历史危化品', 100, 1, '{}', datetime('now'))`).run();
    mocks.auth.mockResolvedValue({ user: { id: 'u-reorder', email: 'reorder@example.com', role: 'customer', sessionId: 's-1' } });

    const res = await reorderPost(
      new Request('http://localhost/api/orders/ord-haz/reorder', { method: 'POST' }),
      { params: Promise.resolve({ id: 'ord-haz' }) },
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ unavailable: ['历史危化品'] });
  });
});
