import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NewOrderPage from '@/app/admin/orders/new/page';
import { adminProxyOrderErrorMessage, buildAdminProxyOrderBody } from '@/data/admin-proxy-order';

const cart = vi.hoisted(() => ({
  items: [] as unknown[],
  removeItem: vi.fn(),
}));
const navigation = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('@/context/CartContext', () => ({
  useCart: () => cart,
  getProductCartItemKey: (item: { product: { id: string } }) => item.product.id,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: navigation.push }) }));
vi.mock('next-auth/react', () => ({
  useSession: () => ({
    data: { user: { id: 'admin_test_id', email: 'admin@test.com', name: 'Admin', role: 'admin' } },
    status: 'authenticated',
  }),
}));

const customer = {
  id: 'cust_1',
  name: '李老师',
  email: 'buyer@lab.test',
  institution: '清华大学',
  addresses: [{
    id: 'addr_1',
    userId: 'cust_1',
    name: '李老师',
    phone: '13800001111',
    address: '北京市海淀区学院路1号',
    institution: '清华大学',
    label: null,
    isDefault: 1,
  }],
};

describe('代客下单请求', () => {
  it('提交客户邮箱、地址快照和第三方费用，不带 forCustomerId', () => {
    const body = buildAdminProxyOrderBody({
      customerId: customer.id,
      customerEmail: 'buyer@lab.test',
      paymentMethod: 'rjmart',
      subtotal: 200,
      address: {
        id: 'addr_1',
        name: '李老师',
        phone: '13800001111',
        address: '北京市海淀区学院路1号',
        institution: '清华大学',
      },
      items: [{
        productId: 'p1',
        name: '抗体A',
        brand: 'CST',
        catalogNumber: 'CST-1',
        spec: '100ul',
        price: 100,
        quantity: 2,
        shippedQty: 0,
        leadTime: null,
        status: 'pending',
      }],
    });

    expect(body.customerEmail).toBe('buyer@lab.test');
    expect(body.addressId).toBe('addr_1');
    expect(body.addressName).toBe('李老师');
    expect(body.addressPhone).toBe('13800001111');
    expect(body.customerId).toBe(customer.id);
    expect(body.addressText).toBe('北京市海淀区学院路1号');
    expect(body.addressInstitution).toBe('清华大学');
    expect(body.shippingFee).toBe(0);
    expect(body.platformFee).toBe(0);
    expect(body.transferFee).toBe(0);
    expect(body).not.toHaveProperty('forCustomerId');
    expect(body).not.toHaveProperty('extraFee');
  });

  it('支持手工覆盖运费字段 shippingFeeOverride', () => {
    const body = buildAdminProxyOrderBody({
      customerId: customer.id,
      customerEmail: 'buyer@lab.test',
      paymentMethod: 'rjmart',
      subtotal: 200,
      shippingFeeOverride: 25.5,
      items: [{
        productId: 'p1',
        name: '抗体A',
        brand: 'CST',
        catalogNumber: 'CST-1',
        spec: '100ul',
        price: 100,
        quantity: 2,
        shippedQty: 0,
        leadTime: null,
        status: 'pending',
      }],
    });
    expect(body.shippingFee).toBe(25.5);
    expect(body.platformFee).toBe(0);
    expect(body.transferFee).toBe(0);
  });

  it('把权限和地址错误转成可操作的中文提示', () => {
    expect(adminProxyOrderErrorMessage(403, 'Forbidden')).toBe('没有代客下单权限，请联系管理员开通后再试');
    expect(adminProxyOrderErrorMessage(403, 'Admin MFA required')).toContain('再次确认身份');
    expect(adminProxyOrderErrorMessage(400, '所选地址不属于该客户，请重新选择')).toBe('所选地址不属于该客户，请重新选择');
    expect(adminProxyOrderErrorMessage(500, 'Internal server error')).toBe('创建订单失败，请重试');
  });
});

describe('代客下单页', () => {
  beforeEach(() => {
    cart.items = [{
      isQuickOrder: false,
      product: {
        id: 'p1',
        name: '抗体A',
        brand: 'CST',
        catalogNumber: 'CST-1',
        spec: '100ul',
        target: null,
        price: 100,
        promotionalPrice: null,
        promotion: null,
        originalPrice: null,
      },
      quantity: 2,
    }];
    cart.removeItem.mockReset();
    navigation.push.mockReset();
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('/api/admin/customers')) {
        return new Response(JSON.stringify({ customers: [customer] }), { status: 200 });
      }
      if (String(url) === '/api/admin/orders' && init?.method === 'POST') {
        return new Response(JSON.stringify({ orderId: 'ORD-20261015-001' }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('确认下单时调用管理员订单接口，并把订单记到所选客户和地址', async () => {
    render(<NewOrderPage />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/admin/customers'));

    fireEvent.click(screen.getByRole('button', { name: /请选择客户/ }));
    fireEvent.click(await screen.findByRole('button', { name: /李老师/ }));
    fireEvent.click(screen.getByRole('button', { name: /13800001111/ }));
    fireEvent.click(screen.getByRole('button', { name: /锐竞/ }));
    fireEvent.click(screen.getByRole('button', { name: /确认下单/ }));

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/admin/orders', expect.objectContaining({ method: 'POST' })));
    const orderCall = vi.mocked(fetch).mock.calls.find((call) => String(call[0]) === '/api/admin/orders');
    const body = JSON.parse(String((orderCall?.[1] as RequestInit).body));
    expect(body.customerEmail).toBe('buyer@lab.test');
    expect(body.addressId).toBe('addr_1');
    expect(body.customerId).toBe(customer.id);
    expect(body.addressText).toBe('北京市海淀区学院路1号');
    expect(body.shippingFee).toBe(0);
    expect(body.platformFee).toBe(0);
    expect(body.transferFee).toBe(0);
    expect(body).not.toHaveProperty('forCustomerId');
    expect(vi.mocked(fetch).mock.calls.some((call) => String(call[0]) === '/api/orders')).toBe(false);
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/admin/orders'));
    expect(cart.removeItem).toHaveBeenCalledWith('p1');
  });

  it('支持管理员手工修改运费并一键恢复自动估算', async () => {
    render(<NewOrderPage />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/admin/customers'));

    fireEvent.click(screen.getByRole('button', { name: /请选择客户/ }));
    fireEvent.click(await screen.findByRole('button', { name: /李老师/ }));
    fireEvent.click(screen.getByRole('button', { name: /13800001111/ }));
    fireEvent.click(screen.getByRole('button', { name: /锐竞/ }));

    const shippingInput = screen.getByLabelText('运费金额') as HTMLInputElement;
    expect(shippingInput.value).toBe('0');
    fireEvent.change(shippingInput, { target: { value: '35.50' } });
    expect(screen.getByRole('button', { name: '恢复自动估算' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /确认下单/ }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/admin/orders', expect.objectContaining({ method: 'POST' })));
    const orderCall = vi.mocked(fetch).mock.calls.find((call) => String(call[0]) === '/api/admin/orders');
    const body = JSON.parse(String((orderCall?.[1] as RequestInit).body));
    expect(body.shippingFee).toBe(35.5);

    fireEvent.click(screen.getByRole('button', { name: '恢复自动估算' }));
    expect((screen.getByLabelText('运费金额') as HTMLInputElement).value).toBe('0');
  });

  it('没有订单写权限时说明下一步，而不是把失败当成已下单', async () => {
    vi.mocked(fetch).mockImplementation(async (url: RequestInfo | URL) => {
      if (String(url).includes('/api/admin/customers')) {
        return new Response(JSON.stringify({ customers: [customer] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
    });
    render(<NewOrderPage />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/admin/customers'));

    fireEvent.click(screen.getByRole('button', { name: /请选择客户/ }));
    fireEvent.click(await screen.findByRole('button', { name: /李老师/ }));
    fireEvent.click(screen.getByRole('button', { name: /对公转账/ }));
    fireEvent.click(screen.getByRole('button', { name: /确认下单/ }));

    expect(await screen.findByText('没有代客下单权限，请联系管理员开通后再试')).toBeInTheDocument();
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('支持在页内搜索目录与选择规格直接加入代客下单，且价格无 NaN', async () => {
    cart.items = [];
    vi.mocked(fetch).mockImplementation(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('/api/admin/customers')) {
        return new Response(JSON.stringify({ customers: [customer] }), { status: 200 });
      }
      if (target.includes('/api/admin/orders/catalog')) {
        return new Response(JSON.stringify({
          products: [{
            id: 'prod_ab',
            name: '抗兔二抗',
            brand: 'Abcam',
            catalogNumber: 'AB-100',
            spec: '100 ul',
            salesUnit: '支',
            price: 1200,
            originalPrice: 1500,
            promotionalPrice: null,
            inStock: true,
            variants: [{
              id: 'var_500',
              catalogNumber: 'AB-100-500',
              spec: '500 ul',
              price: 4800,
              originalPrice: 5500,
              promotionalPrice: 4200,
              packageType: 'box',
              salesUnit: '盒',
              baseQuantity: 5,
            }],
          }],
        }), { status: 200 });
      }
      if (target === '/api/admin/orders' && init?.method === 'POST') {
        return new Response(JSON.stringify({ orderId: 'ORD-20261214-001' }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    });

    render(<NewOrderPage />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/admin/customers'));

    fireEvent.click(screen.getByRole('button', { name: /从商品库添加/ }));
    fireEvent.change(screen.getByLabelText('搜索订单商品目录'), { target: { value: 'AB-100' } });
    const variantBtn = await screen.findByRole('button', { name: /500 ul · AB-100-500/ });
    fireEvent.click(variantBtn);
    fireEvent.click(screen.getByRole('button', { name: '添加' }));

    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(await screen.findByText('抗兔二抗')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /请选择客户/ }));
    fireEvent.click(await screen.findByRole('button', { name: /李老师/ }));
    fireEvent.click(screen.getByRole('button', { name: /13800001111/ }));
    fireEvent.click(screen.getByRole('button', { name: /对公转账/ }));
    fireEvent.click(screen.getByRole('button', { name: /确认下单/ }));

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/admin/orders', expect.objectContaining({ method: 'POST' })));
    const postCall = vi.mocked(fetch).mock.calls.find(([url]) => String(url) === '/api/admin/orders');
    const body = JSON.parse(String((postCall?.[1] as RequestInit).body));
    expect(body.items).toEqual([
      expect.objectContaining({
        productId: 'prod_ab',
        variantId: 'var_500',
        catalogNumber: 'AB-100-500',
        spec: '500 ul',
        unit: '盒',
        price: 4200,
        quantity: 1,
      }),
    ]);
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/admin/orders'));
  });

  it('客户下拉打开时将客户区块层级置顶于配送地址之上并使用弹窗不透明底色', async () => {
    render(<NewOrderPage />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/admin/customers'));

    const customerHeading = screen.getByRole('heading', { name: '1. 选择客户' });
    const customerSection = customerHeading.closest('section');
    const addressSection = screen.getByRole('heading', { name: '2. 配送地址' }).closest('section');

    expect(customerSection?.className).toContain('z-10');
    expect(addressSection?.className).toContain('z-0');

    fireEvent.click(screen.getByRole('button', { name: /请选择客户/ }));

    expect(customerSection?.className).toContain('z-30');
    const searchInput = await screen.findByPlaceholderText('搜索客户姓名、机构、邮箱或手机号...');
    const dropdownPanel = searchInput.closest('.customer-dropdown');
    expect(dropdownPanel?.className).toContain('z-50');
    expect(dropdownPanel?.className).toContain('bg-[var(--brand-color-bg-modal)]');
  });
});
