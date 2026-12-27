import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as executeRoute } from '@/app/api/internal/harness/v2/execute/route';
import { GET as inquiryRoute } from '@/app/api/internal/harness/v2/read/inquiries/[id]/route';
import { GET as operationsRoute } from '@/app/api/internal/harness/v2/read/operations/route';
import { GET as orderRoute } from '@/app/api/internal/harness/v2/read/orders/[id]/route';
import { GET as suppliersRoute } from '@/app/api/internal/harness/v2/read/suppliers/route';
import { GET as userDetailRoute } from '@/app/api/internal/harness/v2/read/users/[id]/route';
import { sha256Hex } from '@/lib/harness-tools/auth';
import { redactBrainV2 } from '@/lib/harness-tools/brain-v2-redaction';
import { isValidGb32100TaxId } from '@/lib/order-invoice';
import { prisma } from '@/lib/prisma';
import { getTestDb } from './db-helpers';
import { clearV2Database, fixture, seedV2Order, seedV2Records, v2Request } from './harness-brain-v2-fixture';

const VALID_GB32100_NUMERIC = '124600007543833866';
const INVALID_GB32100_NUMERIC = '124600007543833867';
const SYNTHETIC_PAN_16 = '4111111111111111';

function configureWave1(options?: {
  region?: 'cn' | 'intl';
  extraClients?: unknown[];
  policyOverrides?: Record<string, unknown>;
}) {
  vi.stubEnv('AUTH_URL', fixture.origin);
  vi.stubEnv('AUTH_SECRET', 'synthetic-wave1-auth-secret');
  const region = options?.region ?? 'cn';
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
    enabled: true,
    environment: 'staging',
    clients: [
      {
        clientId: 'synthetic-brain-v2-read',
        tokenSha256: sha256Hex('synthetic-brain-v2-read-secret'),
        allowedRegions: [region],
        expiresAt: '2099-01-01T00:00:00.000Z',
        scopes: ['harness.brain.v2.read'],
      },
      {
        clientId: 'synthetic-brain-v2-execute',
        tokenSha256: sha256Hex('synthetic-brain-v2-execute-secret'),
        allowedRegions: [region],
        expiresAt: '2099-01-01T00:00:00.000Z',
        scopes: ['harness.brain.v2.execute'],
        brainV2: {
          actorId: fixture.actor.id,
          inquiryExecute: true,
          orderExecute: true,
          supplierExecute: true,
          supplierCreate: true,
          userReview: true,
          organizationReview: true,
          researchGroupReview: true,
          ...options?.policyOverrides,
        },
      },
      ...(options?.extraClients ?? []),
    ],
  }));
}

async function createScopedActor(id: string, email: string, permissions: string[]) {
  await prisma.user.create({ data: { id, email, role: 'admin', approvalStatus: 'approved' } });
  const permIds: string[] = [];
  for (const key of permissions) {
    const [resource, action] = key.split('.');
    const perm = await prisma.adminPermission.upsert({
      where: { key },
      update: {},
      create: { id: `perm-${key}`, key, resource: resource ?? key, action: action ?? 'access', name: key },
    });
    permIds.push(perm.id);
  }
  await prisma.adminRole.create({
    data: {
      id: `role-${id}`,
      key: `role_${id}`,
      name: `Scoped ${id}`,
      permissions: { create: permIds.map(permissionId => ({ permissionId })) },
      users: { create: { userId: id } },
    },
  });
}

describe('Harness Brain V2 Wave 1 (D1 supplier profile, D3 invoice/profile/org/group, D4 supplier quote)', () => {
  beforeEach(async () => {
    const db = getTestDb();
    db.exec(`
      CREATE TABLE IF NOT EXISTS "SecurityEvent" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT,
        "eventType" TEXT NOT NULL,
        "ip" TEXT,
        "userAgent" TEXT,
        "metadata" TEXT,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "SecurityEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
      );
      DELETE FROM "SecurityEvent";
    `);
    clearV2Database();
    vi.unstubAllEnvs();
    configureWave1();
    await seedV2Records();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects cross-region dynamic supplierExecute writers in LIBEREAL_HARNESS_TOOLS_CONFIG', async () => {
    configureWave1({
      region: 'cn',
      extraClients: [
        {
          clientId: 'synthetic-intl-supplier',
          tokenSha256: sha256Hex('synthetic-intl-supplier-secret'),
          allowedRegions: ['intl'],
          expiresAt: '2099-01-01T00:00:00.000Z',
          scopes: ['harness.brain.v2.execute'],
          brainV2: {
            actorId: fixture.actor.id,
            supplierContactIds: ['contact-intl-only'],
          },
        },
      ],
    });
    const res = await suppliersRoute(v2Request('read/suppliers'));
    expect(res.status).toBe(503);
  });

  it('D1: creates and updates supplier profile + agreements + owner_chat contact with cost permission guard & sub-brand isolation', async () => {
    // 1. Read create version & available brands
    const read1 = await (await suppliersRoute(v2Request('read/suppliers?q=Nonexistent'))).json();
    expect(read1.ok).toBe(true);
    const createVersion = read1.data.createSupplierExpectedVersion as string;
    expect(createVersion).toMatch(/^[a-f0-9]{64}$/);
    expect(Array.isArray(read1.data.availableBrandKeys)).toBe(true);

    // 2. Scoped actor with purchases.write ONLY can create supplier + non-cost agreement + owner_chat contact
    await createScopedActor('buyer-only-admin', 'buyer-only@example.invalid', ['admin.access', 'purchases.write']);
    configureWave1({ policyOverrides: { actorId: 'buyer-only-admin' } });

    const createPayload = {
      action: 'supplier.upsert_profile',
      idempotencyKey: 'wave1-sup-create-1',
      expectedVersion: createVersion,
      supplier: {
        name: 'Synthetic Wave1 Supplier',
        code: 'SW1-001',
        supplierType: 'authorized_agent',
        region: 'Shanghai',
        paymentTerms: '月结 30 天',
      },
      agreements: [
        {
          brandKey: fixture.brand,
          isPrimary: true,
          status: 'active',
          supplyScope: 'full',
          leadTimeNote: '3-5 工作日',
        },
      ],
      contact: {
        contactName: 'Li Ming',
        email: 'liming@supplier.invalid',
        phone: '021-5550101',
        enabled: true,
        sourceReference: 'owner_chat:msg-20261227-01',
      },
    };
    const createRes = await executeRoute(v2Request('execute', { credential: 'execute', body: createPayload }));
    expect(createRes.status).toBe(200);
    const created = await createRes.json();
    expect(created.data.status).toBe('saved');
    expect(created.data.supplierId).toBeTruthy();
    expect(created.data.contactId).toBeTruthy();
    expect(created.data.agreementIds).toHaveLength(1);
    expect(created.data.idempotentReplay).toBe(false);

    // AuditLog targetType must be Supplier
    const audit = await prisma.auditLog.findUnique({ where: { id: created.data.auditLogId } });
    expect(audit?.targetType).toBe('Supplier');

    // Idempotent replay succeeds
    const replayRes = await executeRoute(v2Request('execute', { credential: 'execute', body: createPayload }));
    expect(replayRes.status).toBe(200);
    expect((await replayRes.json()).data.idempotentReplay).toBe(true);

    // Conflict with different payload on same idempotencyKey
    const conflictIdem = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: { ...createPayload, reason: 'different' },
    }));
    expect(conflictIdem.status).toBe(409);

    // Duplicate supplier name rejected
    const dupRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: { ...createPayload, idempotencyKey: 'wave1-sup-dup-name' },
    }));
    expect(dupRes.status).toBe(409);

    // Cost discount write blocked without pricing.write
    const costBlocked = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'supplier.upsert_profile',
        idempotencyKey: 'wave1-sup-cost-blocked',
        expectedVersion: created.data.newVersion,
        supplierId: created.data.supplierId,
        supplier: { name: 'Synthetic Wave1 Supplier' },
        agreements: [
          {
            brandKey: fixture.brand,
            regularCostDiscountRate: 0.72,
            costTaxBasis: 'included',
          },
        ],
      },
    }));
    expect(costBlocked.status).toBe(403);

    // Switch back to super_admin (has pricing.write) -> cost update succeeds
    configureWave1();
    const costOk = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'supplier.upsert_profile',
        idempotencyKey: 'wave1-sup-cost-ok',
        expectedVersion: created.data.newVersion,
        supplierId: created.data.supplierId,
        supplier: { name: 'Synthetic Wave1 Supplier' },
        agreements: [
          {
            brandKey: fixture.brand,
            regularCostDiscountRate: 0.72,
            costTaxBasis: 'included',
          },
        ],
      },
    }));
    expect(costOk.status).toBe(200);
    const costOkJson = await costOk.json();
    expect(costOkJson.data.status).toBe('saved');

    // Stale expectedVersion rejected
    const staleRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'supplier.upsert_profile',
        idempotencyKey: 'wave1-sup-stale',
        expectedVersion: created.data.newVersion,
        supplierId: created.data.supplierId,
        supplier: { name: 'Synthetic Wave1 Supplier', notes: 'stale' },
      },
    }));
    expect(staleRes.status).toBe(409);

    // Sub-brand isolation rejected when parent brand has sub-brands in catalog
    await prisma.product.create({
      data: {
        id: 'prod-sub-parent-test',
        brandRecordId: fixture.brandId,
        brand: 'ParentBrandX',
        subBrand: 'SubBrandY',
        catalogNumber: 'PBX-001',
        name: 'Parent Sub Reagent',
        category: 'Synthetic',
        price: 100,
        originalPrice: 100,
        costPrice: 50,
        stockQuantity: 1,
      },
    });
    const subFail = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'supplier.upsert_profile',
        idempotencyKey: 'wave1-sup-subbrand',
        expectedVersion: costOkJson.data.newVersion,
        supplierId: created.data.supplierId,
        supplier: { name: 'Synthetic Wave1 Supplier' },
        agreements: [{ brandKey: 'ParentBrandX', isPrimary: false }],
      },
    }));
    expect(subFail.status).toBe(409);
    expect((await subFail.json()).code).toBe('SUB_BRAND_SEPARATE_REQUIRED');

    // Read suppliers list includes supplier even without contacts (test 0-contact supplier)
    const zeroContactSup = await prisma.supplier.create({
      data: { id: 'sup-zero-contact', name: 'Zero Contact Supplier', status: 'active' },
    });
    const listZero = await (await suppliersRoute(v2Request('read/suppliers?q=Zero%20Contact'))).json();
    expect(listZero.data.suppliers.rows).toHaveLength(1);
    expect(listZero.data.suppliers.rows[0].id).toBe(zeroContactSup.id);
    expect(listZero.data.suppliers.rows[0].contacts).toHaveLength(0);
  });

  it('D3: updates Order corporate invoice with strict GB 32100 validation and keeps 18-digit USCC unredacted while redacting PAN', async () => {
    expect(isValidGb32100TaxId(VALID_GB32100_NUMERIC)).toBe(true);
    expect(isValidGb32100TaxId(INVALID_GB32100_NUMERIC)).toBe(false);
    expect(redactBrainV2({ invoiceTaxId: VALID_GB32100_NUMERIC, card: SYNTHETIC_PAN_16 })).toEqual({
      invoiceTaxId: VALID_GB32100_NUMERIC,
      card: '[REDACTED]',
    });

    await seedV2Order();
    const orderBefore = await (await orderRoute(
      v2Request(`read/orders/${fixture.orderId}`),
      { params: Promise.resolve({ id: fixture.orderId }) },
    )).json();
    const invoiceAction = orderBefore.data.availableActions.find(
      (a: { action: string }) => a.action === 'order.update_invoice_profile',
    );
    expect(invoiceAction?.enabled).toBe(true);

    // Invalid GB 32100 check digit rejected with 400
    const badTaxRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'order.update_invoice_profile',
        idempotencyKey: 'wave1-inv-bad',
        expectedVersion: invoiceAction.expectedVersion,
        orderId: fixture.orderId,
        invoiceTitle: '海南大学测试单位',
        invoiceTaxId: INVALID_GB32100_NUMERIC,
      },
    }));
    expect(badTaxRes.status).toBe(400);

    // Valid 18-digit all-numeric GB 32100 tax ID saved and preserved unredacted
    const okRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'order.update_invoice_profile',
        idempotencyKey: 'wave1-inv-ok',
        expectedVersion: invoiceAction.expectedVersion,
        orderId: fixture.orderId,
        invoiceTitle: '海南大学测试单位',
        invoiceTaxId: VALID_GB32100_NUMERIC,
      },
    }));
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.data.status).toBe('saved');

    const orderAfter = await (await orderRoute(
      v2Request(`read/orders/${fixture.orderId}`),
      { params: Promise.resolve({ id: fixture.orderId }) },
    )).json();
    expect(orderAfter.data.order.invoiceTitle).toBe('海南大学测试单位');
    expect(orderAfter.data.order.invoiceTaxId).toBe(VALID_GB32100_NUMERIC);

    const events = await prisma.orderEvent.findMany({
      where: { orderId: fixture.orderId, type: 'invoice_info_updated' },
    });
    expect(events).toHaveLength(1);

    // AuditLog preserves GB 32100 tax ID unredacted
    const audit = await prisma.auditLog.findUnique({ where: { id: okJson.data.auditLogId } });
    expect(audit?.targetType).toBe('Order');
    expect(JSON.parse(audit?.afterData ?? '{}').invoiceTaxId).toBe(VALID_GB32100_NUMERIC);

    // Stale version conflict
    const stale = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'order.update_invoice_profile',
        idempotencyKey: 'wave1-inv-stale',
        expectedVersion: invoiceAction.expectedVersion,
        orderId: fixture.orderId,
        invoiceTitle: 'Another Title',
        invoiceTaxId: VALID_GB32100_NUMERIC,
      },
    }));
    expect(stale.status).toBe(409);

    // Completed order locked
    await prisma.order.update({ where: { id: fixture.orderId }, data: { status: 'completed' } });
    const locked = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'order.update_invoice_profile',
        idempotencyKey: 'wave1-inv-locked',
        expectedVersion: okJson.data.newVersion,
        orderId: fixture.orderId,
        invoiceTitle: 'Locked',
        invoiceTaxId: VALID_GB32100_NUMERIC,
      },
    }));
    expect(locked.status).toBe(409);
  });

  it('D3: updates customer profile with legacy institution mirrors and blocks admin accounts', async () => {
    await seedV2Order();
    const detailRes = await userDetailRoute(
      v2Request(`read/users/${fixture.customer.id}`),
      { params: Promise.resolve({ id: fixture.customer.id }) },
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    const updateAction = detail.data.availableActions.find((a: { action: string }) => a.action === 'user.update_profile');
    expect(updateAction?.enabled).toBe(true);
    expect(detail.data.orders.rows[0]).toHaveProperty('invoiceTaxId');

    const badPhone = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'user.update_profile',
        idempotencyKey: 'wave1-user-bad-phone',
        expectedVersion: updateAction.expectedVersion,
        userId: fixture.customer.id,
        profile: { phone: 'not-a-phone' },
      },
    }));
    expect(badPhone.status).toBe(400);

    const okRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'user.update_profile',
        idempotencyKey: 'wave1-user-ok',
        expectedVersion: updateAction.expectedVersion,
        userId: fixture.customer.id,
        profile: {
          phone: '13800138000',
          institutionType: '高校',
          institutionName: '北京大学',
          institutionUnit: '生命科学学院',
          department: '分子生物学系',
          piLab: '张课题组',
        },
      },
    }));
    expect(okRes.status).toBe(200);
    const updatedUser = await prisma.user.findUniqueOrThrow({ where: { id: fixture.customer.id } });
    expect(updatedUser.phone).toBe('13800138000');
    expect(updatedUser.institution).toContain('北京大学');
    expect(updatedUser.school).toBe('北京大学');
    expect(updatedUser.college).toBe('生命科学学院');
    expect(updatedUser.major).toBe('分子生物学系');

    // Admin user blocked
    const adminBlocked = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'user.update_profile',
        idempotencyKey: 'wave1-user-admin',
        expectedVersion: updateAction.expectedVersion,
        userId: fixture.actor.id,
        profile: { name: 'Nope' },
      },
    }));
    expect(adminBlocked.status).toBe(403);
  });

  it('D3: lists & reviews pending organizations (create + rename) and research groups (approve + reject delete tombstone)', async () => {
    const orgCreate = await prisma.organization.create({
      data: { id: 'org-pending-create', name: 'Pending Org A', status: 'pending', ownerUserId: fixture.customer.id },
    });
    const orgRename = await prisma.organization.create({
      data: {
        id: 'org-pending-rename',
        name: 'Original Org Name',
        pendingName: 'Requested Org Name',
        status: 'pending_reapproval',
        ownerUserId: fixture.customer.id,
      },
    });
    const grpApprove = await prisma.researchGroup.create({
      data: { id: 'grp-pending-approve', name: 'Pending Group Approve', status: 'pending' },
    });
    const grpRejectUser = await prisma.user.create({
      data: { id: 'cust-grp-reject', email: 'grpreject@example.invalid', role: 'customer', institution: 'Inst B' },
    });
    const grpReject = await prisma.researchGroup.create({
      data: {
        id: 'grp-pending-reject',
        name: 'Pending Group Reject',
        status: 'pending',
        members: { create: { userId: grpRejectUser.id, role: 'owner' } },
      },
    });

    const ops = await (await operationsRoute(v2Request('read/operations'))).json();
    expect(ops.data.pendingOrganizations.rows.length).toBeGreaterThanOrEqual(2);
    const createRow = ops.data.pendingOrganizations.rows.find((r: { id: string }) => r.id === orgCreate.id);
    const renameRow = ops.data.pendingOrganizations.rows.find((r: { id: string }) => r.id === orgRename.id);
    const grpApproveRow = ops.data.pendingGroups.rows.find((r: { id: string }) => r.id === grpApprove.id);
    const grpRejectRow = ops.data.pendingGroups.rows.find((r: { id: string }) => r.id === grpReject.id);
    expect(createRow?.expectedVersion).toMatch(/^[a-f0-9]{64}$/);
    expect(grpRejectRow?.ownerEmailDomain).toBe('example.invalid');
    expect(JSON.stringify(ops)).not.toContain('grpreject@example.invalid');

    // Approve org creation
    const approveOrgRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'organization.review',
        idempotencyKey: 'wave1-org-approve',
        expectedVersion: createRow.expectedVersion,
        organizationId: orgCreate.id,
        decision: 'approve',
      },
    }));
    expect(approveOrgRes.status).toBe(200);
    const approvedOrgJson = await approveOrgRes.json();
    expect(approvedOrgJson.data.organizationStatus).toBe('active');
    expect((await prisma.auditLog.findUnique({ where: { id: approvedOrgJson.data.auditLogId } }))?.targetType).toBe('Organization');

    // Reject org rename -> stays active with original name
    const rejectRenameRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'organization.review',
        idempotencyKey: 'wave1-org-reject-rename',
        expectedVersion: renameRow.expectedVersion,
        organizationId: orgRename.id,
        decision: 'reject',
      },
    }));
    expect(rejectRenameRes.status).toBe(200);
    const renamedAfter = await prisma.organization.findUniqueOrThrow({ where: { id: orgRename.id } });
    expect(renamedAfter.status).toBe('active');
    expect(renamedAfter.name).toBe('Original Org Name');
    expect(renamedAfter.pendingName).toBeNull();

    // Approve research group
    const grpOk = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'research_group.review',
        idempotencyKey: 'wave1-grp-approve',
        expectedVersion: grpApproveRow.expectedVersion,
        researchGroupId: grpApprove.id,
        decision: 'approve',
      },
    }));
    expect(grpOk.status).toBe(200);
    const grpApproveAfter = await prisma.researchGroup.findUniqueOrThrow({ where: { id: grpApprove.id } });
    expect(grpApproveAfter.status).toBe('active');
    expect(grpApproveAfter.locked).toBe(true);
    expect((await prisma.auditLog.findUnique({ where: { id: (await grpOk.json()).data.auditLogId } }))?.targetType).toBe('ResearchGroup');

    // Reject research group -> hard-deleted + tombstone + full before snapshot in AuditLog
    const grpRejRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'research_group.review',
        idempotencyKey: 'wave1-grp-reject',
        expectedVersion: grpRejectRow.expectedVersion,
        researchGroupId: grpReject.id,
        decision: 'reject',
      },
    }));
    expect(grpRejRes.status).toBe(200);
    const grpRejJson = await grpRejRes.json();
    expect(grpRejJson.data.status).toBe('rejected');
    expect(await prisma.researchGroup.findUnique({ where: { id: grpReject.id } })).toBeNull();
    const rejAudit = await prisma.auditLog.findUnique({ where: { id: grpRejJson.data.auditLogId } });
    expect(JSON.parse(rejAudit?.beforeData ?? '{}').members).toHaveLength(1);
  });

  it('D4: records supplier written quote and chains seamlessly into inquiry.publish_quote', async () => {
    await prisma.brand.update({
      where: { id: fixture.brandId },
      data: { defaultDiscountRate: 1, supplierQuoteRequiredAbove: 50 },
    });

    const inqBefore = await (await inquiryRoute(
      v2Request(`read/inquiries/${fixture.inquiryId}`),
      { params: Promise.resolve({ id: fixture.inquiryId }) },
    )).json();
    const recordAction = inqBefore.data.availableActions.find(
      (a: { action: string }) => a.action === 'inquiry.record_supplier_quote',
    );
    expect(recordAction?.enabled).toBe(true);

    // Mismatched customerUnitPrice blocked with 409
    const validUntil = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const badPriceRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'inquiry.record_supplier_quote',
        idempotencyKey: 'wave1-inq-bad-price',
        expectedVersion: inqBefore.data.expectedVersion,
        inquiryId: fixture.inquiryId,
        inquiryItemId: fixture.inquiryItemId,
        reply: {
          supplier: fixture.company,
          channel: 'email',
          reference: 'EMAIL-MSG-001',
          supplierUnitPrice: 28,
          customerUnitPrice: 999,
          currency: 'CNY',
          taxBasis: 'included',
          leadTime: '3-5 工作日',
          validUntil,
          conditions: '含税含运',
          customerConditions: '原厂正规渠道',
        },
      },
    }));
    expect(badPriceRes.status).toBe(409);

    // Omit customerUnitPrice -> server derives approved finalPrice and unlocks publish_quote
    const recRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'inquiry.record_supplier_quote',
        idempotencyKey: 'wave1-inq-record-ok',
        expectedVersion: inqBefore.data.expectedVersion,
        inquiryId: fixture.inquiryId,
        inquiryItemId: fixture.inquiryItemId,
        reply: {
          supplier: fixture.company,
          channel: 'qq_group',
          reference: 'QQ-MSG-20261227',
          supplierUnitPrice: 28,
          currency: 'CNY',
          taxBasis: 'included',
          leadTime: '3-5 工作日',
          validUntil,
          conditions: '含税含运',
          customerConditions: '原厂正规渠道',
        },
      },
    }));
    expect(recRes.status).toBe(200);
    const recJson = await recRes.json();
    expect(recJson.data.status).toBe('saved');
    expect(recJson.data.readyToPublish).toBe(true);
    expect(recJson.data.reviewId).toBeTruthy();
    expect(recJson.data.replyHash).toMatch(/^[a-f0-9]{64}$/);
    expect((await prisma.auditLog.findUnique({ where: { id: recJson.data.auditLogId } }))?.targetType).toBe('Inquiry');

    // Immediately chain into inquiry.publish_quote using returned newVersion
    const pubRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'inquiry.publish_quote',
        idempotencyKey: 'wave1-inq-publish-ok',
        expectedVersion: recJson.data.newVersion,
        inquiryId: fixture.inquiryId,
      },
    }));
    expect(pubRes.status).toBe(200);
    const pubJson = await pubRes.json();
    expect(pubJson.data.status).toBe('sent');
    expect(pubJson.data.quoteId).toBeTruthy();
  });

  it('auditor regressions: redacts spaced 18-digit PAN & numeric primitives, strips supplier cost fields on read, blocks userFreeze/supplierCreate cross-region, denies userReview escalation, enforces partial pricing.write/tax/date/legacy/balance/note guards', async () => {
    // P0-2: fake prefix GB32100 MUST fail; spaced 18-digit labeled bank card number & BigInt primitive MUST be redacted even if mod-31 matches
    expect(isValidGb32100TaxId('002202100101234532')).toBe(false);
    expect(isValidGb32100TaxId('622202100101234532')).toBe(true);
    expect(redactBrainV2('银行卡号： 6222 0210 0101 2345 32')).not.toContain('0210');
    expect(redactBrainV2({ card: BigInt('622202100101234532') })).toEqual({ card: '[REDACTED]' });

    // P0-1: readBrainV2Suppliers MUST omit paymentTerms, regularCostDiscountRate, costTaxBasis, costVatRate, scopeNote, notes
    const sup = await prisma.supplier.create({
      data: {
        id: 'sup-cost-hidden',
        name: 'Hidden Cost Supplier',
        status: 'active',
        paymentTerms: '月结 60 天',
        notes: '底价 65 折',
        brandAgreements: {
          create: {
            brandKey: fixture.brand,
            isPrimary: true,
            status: 'active',
            regularCostDiscountRate: 0.65,
            costTaxBasis: 'excluded',
            costVatRate: 0.13,
            scopeNote: '内部成本范围',
            paymentTerms: '预付 30%',
            notes: '返点备注',
          },
        },
      },
    });
    const readRes = await (await suppliersRoute(v2Request('read/suppliers?q=Hidden%20Cost'))).json();
    const row = readRes.data.suppliers.rows.find((r: { id: string }) => r.id === sup.id);
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty('paymentTerms');
    expect(row).not.toHaveProperty('notes');
    expect(row.agreements[0]).not.toHaveProperty('regularCostDiscountRate');
    expect(row.agreements[0]).not.toHaveProperty('costTaxBasis');
    expect(row.agreements[0]).not.toHaveProperty('costVatRate');
    expect(row.agreements[0]).not.toHaveProperty('scopeNote');
    expect(row.agreements[0]).not.toHaveProperty('paymentTerms');
    expect(row.agreements[0]).not.toHaveProperty('notes');

    // P1-1: cross-region userFreeze / supplierCreate conflicts rejected (503)
    configureWave1({
      region: 'cn',
      policyOverrides: { userReview: false, userFreeze: true, organizationReview: false, researchGroupReview: false },
      extraClients: [
        {
          clientId: 'intl-user-review',
          tokenSha256: sha256Hex('intl-user-review-secret'),
          allowedRegions: ['intl'],
          expiresAt: '2099-01-01T00:00:00.000Z',
          scopes: ['harness.brain.v2.execute'],
          brainV2: { actorId: fixture.actor.id, userIds: [fixture.customer.id] },
        },
      ],
    });
    expect((await suppliersRoute(v2Request('read/suppliers'))).status).toBe(503);

    configureWave1({
      region: 'cn',
      policyOverrides: { supplierExecute: false, supplierCreate: true },
      extraClients: [
        {
          clientId: 'intl-supplier-contact',
          tokenSha256: sha256Hex('intl-supplier-contact-secret'),
          allowedRegions: ['intl'],
          expiresAt: '2099-01-01T00:00:00.000Z',
          scopes: ['harness.brain.v2.execute'],
          brainV2: { actorId: fixture.actor.id, supplierContactIds: ['intl-only-contact'] },
        },
      ],
    });
    expect((await suppliersRoute(v2Request('read/suppliers'))).status).toBe(503);

    // P1-2: explicit false denies organization.review / research_group.review even when userReview === true
    const pendingOrg = await prisma.organization.create({
      data: { id: 'org-deny-fallback', name: 'Org Deny', status: 'pending', ownerUserId: fixture.customer.id },
    });
    const pendingGrp = await prisma.researchGroup.create({
      data: { id: 'grp-deny-fallback', name: 'Grp Deny', status: 'pending', points: 5 },
    });
    configureWave1({
      policyOverrides: { userReview: true, organizationReview: false, researchGroupReview: false },
    });
    const opsDeny = await (await operationsRoute(v2Request('read/operations'))).json();
    const orgRow = opsDeny.data.pendingOrganizations.rows.find((r: { id: string }) => r.id === pendingOrg.id);
    const grpRow = opsDeny.data.pendingGroups.rows.find((r: { id: string }) => r.id === pendingGrp.id);
    const orgDenied = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'organization.review',
        idempotencyKey: 'wave1-org-explicit-deny',
        expectedVersion: orgRow.expectedVersion,
        organizationId: pendingOrg.id,
        decision: 'approve',
      },
    }));
    expect(orgDenied.status).toBe(403);
    const grpDenied = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'research_group.review',
        idempotencyKey: 'wave1-grp-explicit-deny',
        expectedVersion: grpRow.expectedVersion,
        researchGroupId: pendingGrp.id,
        decision: 'reject',
      },
    }));
    expect(grpDenied.status).toBe(403);

    // P2-5: nonzero balance group reject blocked; note persisted in AuditLog on org approve
    configureWave1();
    const grpBalanceBlocked = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'research_group.review',
        idempotencyKey: 'wave1-grp-balance-block',
        expectedVersion: grpRow.expectedVersion,
        researchGroupId: pendingGrp.id,
        decision: 'reject',
      },
    }));
    expect(grpBalanceBlocked.status).toBe(409);

    const orgNoteRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'organization.review',
        idempotencyKey: 'wave1-org-note',
        expectedVersion: orgRow.expectedVersion,
        organizationId: pendingOrg.id,
        decision: 'approve',
        note: '已核对机构公函',
      },
    }));
    expect(orgNoteRes.status).toBe(200);
    const orgAudit = await prisma.auditLog.findUnique({ where: { id: (await orgNoteRes.json()).data.auditLogId } });
    expect(JSON.parse(orgAudit?.afterData ?? '{}').note).toBe('已核对机构公函');

    // P1-3: partial agreement validUntil < existing validFrom rejected (400) & private websiteUrl rejected (400)
    await prisma.supplierBrandAgreement.updateMany({
      where: { supplierId: sup.id },
      data: { validFrom: new Date('2026-06-01T00:00:00.000Z') },
    });
    const freshSup = (await (await suppliersRoute(v2Request('read/suppliers?q=Hidden%20Cost'))).json()).data.suppliers.rows[0];
    const badDateRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'supplier.upsert_profile',
        idempotencyKey: 'wave1-sup-partial-date-bad',
        expectedVersion: freshSup.expectedVersion,
        supplierId: sup.id,
        supplier: { name: sup.name },
        agreements: [{ brandKey: fixture.brand, validUntil: '2026-01-01T00:00:00.000Z' }],
      },
    }));
    expect(badDateRes.status).toBe(400);

    const privateUrlRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'supplier.upsert_profile',
        idempotencyKey: 'wave1-sup-private-url',
        expectedVersion: freshSup.expectedVersion,
        supplierId: sup.id,
        supplier: { name: sup.name, websiteUrl: 'http://127.0.0.1:8080/internal' },
      },
    }));
    expect(privateUrlRes.status).toBe(400);

    // P2-2: partial user.update_profile preserves legacy school when institutionName is null
    await prisma.user.update({
      where: { id: fixture.customer.id },
      data: { institutionType: '高校', institutionName: null, school: 'Legacy University' },
    });
    const detailLegacy = await (await userDetailRoute(
      v2Request(`read/users/${fixture.customer.id}`),
      { params: Promise.resolve({ id: fixture.customer.id }) },
    )).json();
    const updLegacyRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'user.update_profile',
        idempotencyKey: 'wave1-user-preserve-legacy',
        expectedVersion: detailLegacy.data.expectedVersion,
        userId: fixture.customer.id,
        profile: { piLab: 'New PI Lab' },
      },
    }));
    expect(updLegacyRes.status).toBe(200);
    const userAfterLegacy = await prisma.user.findUniqueOrThrow({ where: { id: fixture.customer.id } });
    expect(userAfterLegacy.school).toBe('Legacy University');

    // P2-3: supplierUnitPrice with >2 decimals rejected at schema layer with 400
    const inqCheck = await (await inquiryRoute(
      v2Request(`read/inquiries/${fixture.inquiryId}`),
      { params: Promise.resolve({ id: fixture.inquiryId }) },
    )).json();
    const badDecimalRes = await executeRoute(v2Request('execute', {
      credential: 'execute',
      body: {
        action: 'inquiry.record_supplier_quote',
        idempotencyKey: 'wave1-inq-bad-decimals',
        expectedVersion: inqCheck.data.expectedVersion,
        inquiryId: fixture.inquiryId,
        inquiryItemId: fixture.inquiryItemId,
        reply: {
          supplier: fixture.company,
          channel: 'email',
          reference: 'EMAIL-DEC',
          supplierUnitPrice: 28.123,
          currency: 'CNY',
          taxBasis: 'included',
          leadTime: '3 days',
          validUntil: new Date(Date.now() + 86_400_000).toISOString(),
          conditions: 'ok',
          customerConditions: 'ok',
        },
      },
    }));
    expect(badDecimalRes.status).toBe(400);
  });
});
