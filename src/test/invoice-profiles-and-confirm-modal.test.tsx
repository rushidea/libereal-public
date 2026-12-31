import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const uiMocks = vi.hoisted(() => ({
  auth: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  removeItem: vi.fn(),
  syncFromDb: vi.fn(() => Promise.resolve()),
  syncToDb: vi.fn(),
  setPromotionPreference: vi.fn(),
  cartItems: [
    {
      product: {
        id: 'prod-inv-ui-1',
        name: '合成胎牛血清 FBS',
        brand: 'SyntheticBio',
        catalogNumber: 'SYN-FBS-500',
        spec: '500 mL',
        price: 680,
        inStock: true,
        isListed: true,
      },
      quantity: 2,
      isQuickOrder: false,
    },
  ],
}));

vi.mock('@/lib/auth', () => ({ auth: uiMocks.auth }));
vi.mock('@/lib/legal-documents', () => ({
  getRequiredLegalConsent: vi.fn(async () => ({
    requiredIds: ['checkout-terms'],
    snapshot: { acceptedAt: '2026-12-28T00:00:00.000Z', documents: [{ id: 'checkout-terms', version: 'v1' }] },
  })),
  validateAcceptedLegalIds: vi.fn(() => ({ ok: true, missingIds: [] })),
}));
vi.mock('@/lib/mail', () => ({
  sendAdminOperationalEmail: vi.fn(async () => undefined),
}));
vi.mock('next-auth/react', () => ({
  useSession: () => ({
    data: { user: { id: 'buyer-inv-1', email: 'buyer-inv@synthetic.test', role: 'customer' } },
    status: 'authenticated',
  }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: uiMocks.push, replace: uiMocks.replace }),
}));
vi.mock('@/context/CartContext', () => ({
  useCart: () => ({
    items: uiMocks.cartItems,
    removeItem: uiMocks.removeItem,
    syncFromDb: uiMocks.syncFromDb,
    syncToDb: uiMocks.syncToDb,
    promotionPreference: null,
    setPromotionPreference: uiMocks.setPromotionPreference,
    promotionViewerKey: 'buyer-inv-1',
    promotionIdentityReady: true,
    promotionIdentityError: null,
  }),
  getCartItemKey: (item: { product?: { id?: string; catalogNumber?: string } }) =>
    item.product?.id || item.product?.catalogNumber || 'item',
}));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
vi.mock('@/components/account/OrganizationContextSelect', () => ({ default: () => null }));

import { prisma } from '@/lib/prisma';
import { GET as profilesGET, POST as profilesPOST } from '@/app/api/invoice-profiles/route';
import { PATCH as profilePATCH, DELETE as profileDELETE } from '@/app/api/invoice-profiles/[id]/route';
import { POST as ordersPOST } from '@/app/api/orders/route';
import OrderCheckoutPage from '@/app/order/page';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const buyer = { id: 'buyer-inv-1', email: 'buyer-inv@synthetic.test', role: 'customer' as const };

function jsonReq(url: string, body?: unknown, method = 'POST') {
  return new NextRequest(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('Saved invoice profiles API & third-party checkout confirmation modal', () => {
  beforeAll(() => {
    getTestDb();
  });

  afterAll(() => {
    closeTestDb();
  });

  beforeEach(async () => {
    const db = getTestDb();
    clearAllTables(db);
    seedUser(db, { id: buyer.id, email: buyer.email, name: '发票测试科研员', role: 'customer' });
    uiMocks.auth.mockResolvedValue({
      user: { id: buyer.id, email: buyer.email, name: '发票测试科研员', role: 'customer', sessionId: 'sess-inv-1' },
    });
    uiMocks.push.mockReset();
    uiMocks.replace.mockReset();
    await prisma.product.create({
      data: {
        id: 'prod-inv-ui-1',
        name: '合成胎牛血清 FBS',
        catalogNumber: 'SYN-FBS-500',
        brand: 'SyntheticBio',
        spec: '500 mL',
        price: 680,
        costPrice: 400,
        costTaxBasis: 'included',
        stockQuantity: 20,
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('persists, deduplicates, switches default, deletes with fallback default, and auto-saves on third-party order creation', async () => {
    // 1. Create first profile -> automatically becomes default
    const create1 = await profilesPOST(
      jsonReq('http://localhost:3000/api/invoice-profiles', {
        title: ' 合成测试大学 ',
        taxId: ' 91000000000000001a ',
      }),
    );
    expect(create1.status).toBe(201);
    const p1 = await create1.json();
    expect(p1).toMatchObject({
      title: '合成测试大学',
      taxId: '91000000000000001A',
      isDefault: true,
    });

    // 2. Duplicate POST is idempotent (200) and does not create a second row
    const dup = await profilesPOST(
      jsonReq('http://localhost:3000/api/invoice-profiles', {
        title: '合成测试大学',
        taxId: '91000000000000001A',
      }),
    );
    expect(dup.status).toBe(200);
    expect(await prisma.invoiceProfile.count({ where: { userId: buyer.id } })).toBe(1);

    // 3. Create second profile -> non-default initially, then PATCH to default
    const create2 = await profilesPOST(
      jsonReq('http://localhost:3000/api/invoice-profiles', {
        title: '合成医学研究院',
        taxId: '12100000400002145K',
      }),
    );
    expect(create2.status).toBe(201);
    const p2 = await create2.json();
    expect(p2.isDefault).toBe(false);

    const patchDefault = await profilePATCH(
      jsonReq(`http://localhost:3000/api/invoice-profiles/${p2.id}`, { isDefault: true }, 'PATCH'),
      { params: Promise.resolve({ id: p2.id }) },
    );
    expect(patchDefault.status).toBe(200);

    const listRes = await profilesGET();
    const list = await listRes.json() as Array<{ id: string; title: string; isDefault: boolean }>;
    expect(list.map((row) => [row.id, row.isDefault])).toEqual([
      [p2.id, true],
      [p1.id, false],
    ]);

    // 4. Deleting the default profile promotes the remaining profile back to default
    const delRes = await profileDELETE(
      new NextRequest(`http://localhost:3000/api/invoice-profiles/${p2.id}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: p2.id }) },
    );
    expect(delRes.status).toBe(200);
    const afterDelete = await (await profilesGET()).json() as Array<{ id: string; isDefault: boolean }>;
    expect(afterDelete).toEqual([expect.objectContaining({ id: p1.id, isDefault: true })]);

    // 5. Placing a Casmart third-party order with a new invoice title auto-saves it onto the user's account
    const orderRes = await ordersPOST(
      jsonReq('http://localhost:3000/api/orders', {
        items: [{ productId: 'prod-inv-ui-1', quantity: 1 }],
        paymentMethod: 'casmart',
        invoiceTitle: '喀斯玛结算课题单位',
        invoiceTaxId: '91110000000000005B',
        acceptedLegalIds: ['checkout-terms'],
      }),
    );
    expect(orderRes.status).toBe(200);
    const savedProfiles = await prisma.invoiceProfile.findMany({
      where: { userId: buyer.id },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    expect(savedProfiles).toHaveLength(2);
    expect(savedProfiles.map((p) => p.title)).toContain('喀斯玛结算课题单位');
  });

  it('requires & saves invoice title on third-party platforms and shows order details + invoice title in the confirmation modal', async () => {
    const savedStore: Array<{ id: string; title: string; taxId: string; isDefault: boolean }> = [
      {
        id: 'inv-prof-1',
        title: '南京合成生物大学',
        taxId: '12320000466001234A',
        isDefault: true,
      },
    ];
    const orderPayloads: Array<Record<string, unknown>> = [];

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/profile')) {
        return Response.json({ profile: { approvalStatus: 'approved', isAdmin: false } });
      }
      if (url.includes('/api/kyc/status')) {
        return Response.json({ kycStatus: 'approved', thresholdYuan: 1000, kycDocType: null, kycRejectReason: null });
      }
      if (url.includes('/api/coupons')) {
        return Response.json([]);
      }
      if (url.includes('/api/points/balance')) {
        return Response.json({
          rate: 1,
          personalPoints: 0,
          group: null,
          dualWallet: {
            policyVersion: 'syn-2026',
            pointsPerYuan: 100,
            personal: { cashWalletCents: 0, rebatePoints: 0, pendingRebatePoints: 0, legacyPoints: 0 },
            group: null,
          },
        });
      }
      if (url.includes('/api/addresses')) {
        return Response.json([
          {
            id: 'addr-inv-1',
            name: '李研究员',
            phone: '13900001234',
            address: '南京市栖霞区仙林大道 163 号生命科学楼',
            institution: '生命科学学院',
            label: null,
            isDefault: true,
          },
        ]);
      }
      if (url === '/api/invoice-profiles' && (!init?.method || init.method === 'GET')) {
        return Response.json(savedStore);
      }
      if (url === '/api/invoice-profiles' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}')) as { title: string; taxId: string };
        const created = { id: 'inv-prof-2', title: body.title, taxId: body.taxId, isDefault: false };
        savedStore.push(created);
        return Response.json(created, { status: 201 });
      }
      if (url.includes('/api/legal/documents')) {
        return Response.json({
          documents: [
            { id: 'checkout-terms', title: '科研试剂采购服务协议', version: 'v1', kind: 'site', sitePath: '/legal' },
          ],
        });
      }
      if (url.includes('/api/orders/pricing-preview')) {
        return Response.json({
          subtotal: 1360,
          promotionDiscount: 0,
          promotionAdjustments: [],
          adjustmentTotal: 27.2,
          adjustments: [{ type: 'platform_fee', label: '支付服务费', amount: 27.2, reason: '由第三方平台加收' }],
          totalBeforePoints: 1387.2,
          total: 1387.2,
          checkoutRevision: 'a'.repeat(64),
          items: [
            {
              productId: 'prod-inv-ui-1',
              catalogNumber: 'SYN-FBS-500',
              unitPrice: 680,
              finalUnitPrice: 680,
              quantity: 2,
              lineTotal: 1360,
              finalLineTotal: 1360,
              pricingSnapshot: '{}',
            },
          ],
        });
      }
      if (url === '/api/orders' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
        orderPayloads.push(body);
        return Response.json({ orderId: 'ORD-SYN-INV-001' }, { status: 201 });
      }
      return Response.json({});
    }));

    render(<OrderCheckoutPage />);

    // Select third-party platform "锐竞" (rjmart)
    const rjmartRadio = await screen.findByLabelText('锐竞');
    fireEvent.click(rjmartRadio);

    // Saved default invoice profile is rendered and auto-filled!
    expect(await screen.findByText('已保存发票抬头')).toBeVisible();
    const titleInput = screen.getByLabelText(/发票抬头/) as HTMLInputElement;
    const taxInput = screen.getByLabelText(/统一社会信用代码/) as HTMLInputElement;
    expect(taxInput.placeholder).toBe('示例：91000000000000000X');
    await waitFor(() => {
      expect(titleInput.value).toBe('南京合成生物大学');
      expect(taxInput.value).toBe('12320000466001234A');
    });

    // Clear title & verify third-party platform requires invoice title before opening modal
    fireEvent.click(screen.getByRole('button', { name: /填写新发票抬头/ }));
    expect(titleInput.value).toBe('');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /确认下单/ })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /确认下单/ }));
    expect((await screen.findAllByText('选择锐竞时请填写发票抬头'))[0]).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Fill a new invoice profile and click "保存此发票抬头"
    fireEvent.change(titleInput, { target: { value: '中国科学院合成生物学研究所' } });
    fireEvent.change(taxInput, { target: { value: '12100000400009999X' } });
    fireEvent.click(screen.getByRole('button', { name: /保存此发票抬头/ }));
    expect(await screen.findByText(/已保存至常用发票抬头/)).toBeVisible();
    expect(screen.getByTestId('saved-invoice-card-inv-prof-2')).toBeVisible();

    // Click "确认下单" -> opens confirmation popup showing order details AND invoice title!
    fireEvent.click(screen.getByRole('button', { name: /确认下单/ }));
    const dialog = await screen.findByRole('dialog', { name: '核对订单明细与发票抬头' });

    const invoiceSection = within(dialog).getByTestId('order-confirm-invoice-section');
    expect(invoiceSection).toHaveTextContent('锐竞');
    expect(invoiceSection).toHaveTextContent('中国科学院合成生物学研究所');
    expect(invoiceSection).toHaveTextContent('12100000400009999X');
    expect(invoiceSection).toHaveTextContent('李研究员 · 13900001234');

    const itemsSection = within(dialog).getByTestId('order-confirm-items-section');
    expect(itemsSection).toHaveTextContent('合成胎牛血清 FBS');
    expect(itemsSection).toHaveTextContent('SYN-FBS-500');
    expect(itemsSection).toHaveTextContent('¥1,360.00');
    expect(itemsSection).toHaveTextContent('支付服务费');
    expect(itemsSection).toHaveTextContent('¥1,387.20');

    // Accept legal agreement and submit from inside the confirmation dialog
    const submitBtn = within(dialog).getByRole('button', { name: '同意并提交订单' });
    expect(submitBtn).toBeDisabled();
    const legalCheckbox = await within(dialog).findByRole('checkbox');
    fireEvent.click(legalCheckbox);
    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(orderPayloads).toHaveLength(1);
    });
    expect(orderPayloads[0]).toMatchObject({
      paymentMethod: 'rjmart',
      invoiceTitle: '中国科学院合成生物学研究所',
      invoiceTaxId: '12100000400009999X',
      acceptedLegalIds: ['checkout-terms'],
    });
  });
});
