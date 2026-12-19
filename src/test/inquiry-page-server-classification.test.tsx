import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProductCartItem } from '@/context/CartContext';

const routerMock = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
}));

const cartState = vi.hoisted(() => ({
  items: [] as ProductCartItem[],
  removeItem: vi.fn(),
  updateQuantity: vi.fn(),
  promotionPreference: null,
  promotionViewerKey: 'user-inquiry-test',
  promotionIdentityReady: true,
  promotionIdentityError: false,
  promotionQuoteGeneration: 100,
}));

vi.mock('next-auth/react', () => ({
  useSession: () => ({
    status: 'authenticated',
    data: { user: { id: 'user-inquiry-test', name: 'Test User', email: 'test@example.com' } },
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
}));

vi.mock('@/context/CartContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/context/CartContext')>()),
  useCart: () => cartState,
}));

vi.mock('@/components/AdaptiveHeader', () => ({ default: () => <header data-testid="header" /> }));
vi.mock('@/components/SiteFooter', () => ({ default: () => <footer data-testid="footer" /> }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => <nav data-testid="mobile-nav" /> }));
vi.mock('@/components/account/OrganizationContextSelect', () => ({ default: () => <div data-testid="org-select" /> }));
vi.mock('@/components/inquiry/InquiryAuthGate', () => ({ default: () => null }));

import InquiryPage from '@/app/inquiry/page';

function makePricedClientItem(id: string, name: string): ProductCartItem {
  return {
    product: {
      id,
      name,
      brand: 'SyntheticBrand',
      catalogNumber: `CAT-${id}`,
      spec: '100ug',
      inStock: true,
      displayPrice: {
        salePrice: 1800,
        showGuestDiscount: false,
        isPromo: false,
        hasPrice: true,
      },
    },
    quantity: 1,
  };
}

describe('InquiryPage server classification', () => {
  afterEach(() => {
    cleanup();
    if (typeof window !== 'undefined') {
      window.sessionStorage?.clear();
    }
    routerMock.replace.mockReset();
    routerMock.push.mockReset();
    cartState.removeItem.mockReset();
    cartState.updateQuantity.mockReset();
    cartState.items = [];
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps inquiry item when server returns null even if client displayPrice hasPrice is true', async () => {
    cartState.items = [makePricedClientItem('prot-1', 'Protected Antibody')];
    cartState.promotionQuoteGeneration += 1;

    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url) === '/api/promotions/cart' && options?.method === 'POST') {
        return new Response(JSON.stringify({
          enabled: true,
          unified: true,
          lineTotals: [null],
          lineBands: [null],
          ordinaryLineTotals: [null],
          total: 0,
          statuses: [],
        }), { status: 200 });
      }
      if (String(url) === '/api/addresses') return new Response('[]', { status: 200 });
      return new Response('{}', { status: 200 });
    }));

    render(<InquiryPage />);

    expect(await screen.findByText('Protected Antibody')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /下一步：填写询价信息/ })).toBeEnabled();
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it('does not redirect to /cart while server pricing preview is pending', async () => {
    cartState.items = [makePricedClientItem('pending-1', 'Pending Inquiry Item')];
    cartState.promotionQuoteGeneration += 1;

    vi.stubGlobal('fetch', vi.fn((url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url) === '/api/promotions/cart' && options?.method === 'POST') {
        return new Promise<Response>(() => {});
      }
      if (String(url) === '/api/addresses') return Promise.resolve(new Response('[]', { status: 200 }));
      return Promise.resolve(new Response('{}', { status: 200 }));
    }));

    render(<InquiryPage />);

    expect(await screen.findByRole('status')).toHaveTextContent('正在核对商品价格与询价范围');
    expect(screen.getByRole('button', { name: /下一步：填写询价信息/ })).toBeDisabled();
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it('shows retry error UI without redirecting when server pricing preview fails, then recovers on retry', async () => {
    cartState.items = [makePricedClientItem('retry-1', 'Retry Inquiry Item')];
    cartState.promotionQuoteGeneration += 1;
    let attempt = 0;

    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url) === '/api/promotions/cart' && options?.method === 'POST') {
        attempt += 1;
        if (attempt === 1) {
          return new Response(JSON.stringify({ error: '核价服务暂时不可用' }), { status: 500 });
        }
        return new Response(JSON.stringify({
          enabled: true,
          unified: true,
          lineTotals: [null],
          lineBands: [null],
          ordinaryLineTotals: [null],
          total: 0,
          statuses: [],
        }), { status: 200 });
      }
      if (String(url) === '/api/addresses') return new Response('[]', { status: 200 });
      return new Response('{}', { status: 200 });
    }));

    render(<InquiryPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('核价服务暂时不可用');
    expect(screen.getByRole('button', { name: /下一步：填写询价信息/ })).toBeDisabled();
    expect(routerMock.replace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '重试核价' }));

    expect(await screen.findByText('Retry Inquiry Item')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /下一步：填写询价信息/ })).toBeEnabled();
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it('redirects to /cart when server pricing confirms all items are directly purchasable', async () => {
    cartState.items = [makePricedClientItem('priced-1', 'Priced Direct Item')];
    cartState.promotionQuoteGeneration += 1;

    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url) === '/api/promotions/cart' && options?.method === 'POST') {
        return new Response(JSON.stringify({
          enabled: true,
          unified: true,
          lineTotals: [180000],
          lineBands: [[{ quantity: 1, unitPriceCents: 180000 }]],
          ordinaryLineTotals: [180000],
          total: 180000,
          statuses: [],
        }), { status: 200 });
      }
      if (String(url) === '/api/addresses') return new Response('[]', { status: 200 });
      return new Response('{}', { status: 200 });
    }));

    render(<InquiryPage />);

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/cart'));
  });
});
