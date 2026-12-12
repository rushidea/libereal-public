// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  consume: vi.fn(),
  syncSupplierInventory: vi.fn(),
}));
vi.mock('@/lib/session', () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock('@/lib/security/security-step-up', () => ({ consumeSecurityStepUpGrant: mocks.consume }));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn() }));
vi.mock('@/lib/inventory', () => ({
  adjustInventoryBatch: vi.fn(), editSupplierInventory: vi.fn(), receiveInventoryBatch: vi.fn(),
  setActualInventory: vi.fn(), setInboundInventory: vi.fn(), syncSupplierInventory: mocks.syncSupplierInventory,
}));

import { POST } from '@/app/api/admin/inventory/supplier/sync/route';

function jsonRequest(body: string, headers: HeadersInit = {}) {
  return new NextRequest('http://localhost/api/admin/inventory/supplier/sync', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body,
  });
}

describe('admin inventory supplier upload guardrails', () => {
  it('authenticates and authorizes before reading a request body', async () => {
    mocks.requireAdmin.mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }));
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode('{not-json'));
        controller.close();
      },
    });
    const request = new NextRequest('http://localhost/api/admin/inventory/supplier/sync', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body, duplex: 'half',
    } as ConstructorParameters<typeof NextRequest>[1]);
    const response = await POST(request);
    expect(response.status).toBe(403);
    expect(request.bodyUsed).toBe(false);
    expect(mocks.requireAdmin).toHaveBeenCalledWith('inventory.write', { skipStepUp: true });
  });

  it('leaves unauthorized multipart bodies unread', async () => {
    mocks.requireAdmin.mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));
    const request = new NextRequest('http://localhost/api/admin/inventory/supplier/sync', {
      method: 'POST', headers: { 'content-type': 'multipart/form-data' }, body: 'malformed',
    });
    expect((await POST(request)).status).toBe(401);
    expect(request.bodyUsed).toBe(false);
  });

  it('rejects a streamed body over the request cap without trusting Content-Length', async () => {
    mocks.requireAdmin.mockResolvedValue({ id: 'admin-1', sessionId: 'session-1' });
    const oversized = new Uint8Array(5 * 1024 * 1024 + 65537);
    const response = await POST(new NextRequest('http://localhost/api/admin/inventory/supplier/sync', {
      method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '1' }, body: oversized,
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'INVALID_FILE_SIZE' });
    expect(mocks.syncSupplierInventory).not.toHaveBeenCalled();
  });

  it('continues to accept an authorized JSON sync after the pre-body check', async () => {
    mocks.requireAdmin.mockResolvedValue({ id: 'admin-1', sessionId: 'session-1' });
    mocks.syncSupplierInventory.mockResolvedValue({ dryRun: true, rows: [] });
    const response = await POST(jsonRequest(JSON.stringify({
      source: 'synthetic', dryRun: true,
      records: [{ brand: 'Mock', catalogNumber: '0001', supplierStatus: 'in_stock', supplierQuantity: 0 }],
    })));
    expect(response.status).toBe(200);
    expect(mocks.syncSupplierInventory).toHaveBeenCalledWith(expect.anything(), expect.any(Array), {
      source: 'synthetic', actorId: 'admin-1', dryRun: true,
    });
  });
});
