import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, PUT } from '@/app/api/cart/route';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), cartRead: vi.fn(), cartWrite: vi.fn(), userRead: vi.fn(), ack: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/prisma', () => ({ prisma: { cart: { findUnique: mocks.cartRead, upsert: mocks.cartWrite }, user: { findUnique: mocks.userRead } } }));
vi.mock('@/lib/notification-ack', () => ({ assertNoPendingForcedAck: mocks.ack }));
vi.mock('@/lib/product-display', () => ({ resolveIsFormalMember: async () => false, attachDisplayPrice: vi.fn() }));

function request(method: string, expected?: string) {
  return new NextRequest('https://example.test/api/cart', { method, headers: expected ? { 'X-Cart-Owner': expected } : {},
    ...(method === 'PUT' ? { body: JSON.stringify({ items: [] }) } : {}) });
}

beforeEach(() => { vi.resetAllMocks(); mocks.auth.mockResolvedValue({ user: { id: 'SYNTH-B' } }); });

it.each([['GET', GET], ['PUT', PUT]] as const)('%s checks the expected owner against the live session before accessing a cart', async (method, route) => {
  for (const staleOwner of [undefined, 'SYNTH-A']) {
    const response = await route(request(method, staleOwner));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'CART_SESSION_CHANGED' });
  }
  mocks.auth.mockResolvedValue(null);
  expect((await route(request(method, 'SYNTH-A'))).status).toBe(401);
  expect(mocks.cartRead).not.toHaveBeenCalled();
  expect(mocks.cartWrite).not.toHaveBeenCalled();
  expect(mocks.userRead).not.toHaveBeenCalled();
});

it('reads and writes only the account confirmed by its session and distinguishes a failed read from an empty cart', async () => {
  mocks.cartRead.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('synthetic read failure'));
  expect(await (await GET(request('GET', 'SYNTH-B'))).json()).toEqual({ items: [] });
  const report = vi.spyOn(console, 'error').mockImplementation(() => {});
  try { expect((await GET(request('GET', 'SYNTH-B'))).status).toBe(500); } finally { report.mockRestore(); }
  mocks.userRead.mockResolvedValue({ role: 'user' });
  expect((await PUT(request('PUT', 'SYNTH-B'))).status).toBe(200);
  expect(mocks.cartRead).toHaveBeenCalledWith({ where: { userId: 'SYNTH-B' } });
  expect(mocks.cartWrite).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'SYNTH-B' }, create: { userId: 'SYNTH-B', items: '[]' } }));
});
