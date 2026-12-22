import { NextRequest } from 'next/server';
import { vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { sha256Hex } from '@/lib/harness-tools/auth';
import { prisma } from '@/lib/prisma';
import { prepareSupplierQuoteReview, recordSupplierQuoteReply } from '@/lib/supplier-quote-review';
import { clearAllTables, getTestDb } from './db-helpers';

export const fixture = {
  origin: 'https://staging.libereal.cn',
  inquiryId: 'INQ-SYNTHV2',
  inquiryItemId: 'synthetic-inquiry-line-v2',
  orderId: 'ORD-20261101-001',
  orderItemId: 'synthetic-order-line-v2',
  brandId: 'synthetic-brand-record-v2',
  brand: 'Synthetic Research Brand',
  productId: 'synthetic-product-v2',
  catalogNumber: 'SYNTH-BRAIN-V2',
  product: 'Synthetic Research Reagent',
  organizationId: 'synthetic-organization-v2',
  institution: 'Synthetic Research Institute',
  contactId: 'synthetic-supplier-v2',
  company: 'Synthetic Supplier Company',
  contact: 'Synthetic Supplier Contact',
  groupId: 'synthetic-research-group-v2',
  group: 'Synthetic Protein Lab',
  customer: { id: 'synthetic-customer-v2', name: 'Synthetic Inquiry Buyer', email: 'buyer@example.invalid' },
  actor: { id: 'synthetic-admin-v2', email: 'operator@example.invalid' },
};

const credentials = {
  read: { clientId: 'synthetic-brain-v2-read', token: 'synthetic-brain-v2-read-secret' },
  execute: { clientId: 'synthetic-brain-v2-execute', token: 'synthetic-brain-v2-execute-secret' },
  legacy: { clientId: 'synthetic-brain-legacy', token: 'synthetic-brain-legacy-secret' },
};
type Credential = keyof typeof credentials;

export function configureV2(extra?: { revoked?: boolean; targets?: string[] }) {
  const makeClient = (credential: Credential, scope: string) => ({
    clientId: credentials[credential].clientId, tokenSha256: sha256Hex(credentials[credential].token),
    allowedRegions: ['cn'], expiresAt: '2099-01-01T00:00:00.000Z', scopes: [scope],
  });
  vi.stubEnv('AUTH_URL', fixture.origin);
  vi.stubEnv('AUTH_SECRET', 'synthetic-brain-v2-auth-secret');
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
    enabled: true, environment: 'staging', clients: [
      { ...makeClient('read', 'harness.brain.v2.read'), revoked: extra?.revoked ?? false },
      { ...makeClient('execute', 'harness.brain.v2.execute'), brainV2: {
        actorId: fixture.actor.id, orderIds: extra?.targets ?? [fixture.orderId],
        inquiryIds: [fixture.inquiryId], supplierContactIds: [fixture.contactId], supplierCreate: true,
      } },
      makeClient('legacy', 'harness.brain.read'),
    ],
  }));
}

export function v2Request(path: string, options: {
  credential?: Credential; token?: string | null; region?: string; origin?: string;
  body?: unknown; headers?: Record<string, string>;
} = {}) {
  const auth = credentials[options.credential ?? 'read'];
  const token = options.token === undefined ? auth.token : options.token;
  return new NextRequest((options.origin ?? fixture.origin) + '/api/internal/harness/v2/' + path, {
    method: options.body === undefined ? 'GET' : 'POST',
    headers: {
      'x-libereal-harness-client-id': auth.clientId, 'x-libereal-harness-env': 'staging',
      'x-libereal-harness-region': options.region ?? 'cn',
      ...(token && { 'x-libereal-harness-token': token }),
      ...(options.body !== undefined && { 'content-type': 'application/json' }),
      ...options.headers,
    },
    ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
  });
}

export function clearV2Database() {
  const db = getTestDb();
  if (!db.prepare("SELECT name FROM sqlite_master WHERE name='BusinessLetterContact'").get()) {
    db.exec(readFileSync('prisma/migrations/20261117020000_business_letter_contacts/migration.sql', 'utf8'));
    db.exec('ALTER TABLE "BusinessLetterContact" ADD COLUMN "supplierId" TEXT; CREATE INDEX "BusinessLetterContact_supplierId_idx" ON "BusinessLetterContact"("supplierId");');
  } else {
    const cols = db.prepare("PRAGMA table_info('BusinessLetterContact')").all() as Array<{ name: string }>;
    if (!cols.some((col) => col.name === 'supplierId')) {
      db.exec('ALTER TABLE "BusinessLetterContact" ADD COLUMN "supplierId" TEXT; CREATE INDEX IF NOT EXISTS "BusinessLetterContact_supplierId_idx" ON "BusinessLetterContact"("supplierId");');
    }
  }
  db.exec('DELETE FROM BusinessLetterContact; DELETE FROM ResearchGroupMember;');
  clearAllTables(db);
}

export async function seedV2Records() {
  const f = fixture;
  await prisma.user.create({ data: { ...f.actor, role: 'admin', approvalStatus: 'approved' } });
  await prisma.adminRole.create({ data: {
    id: 'synthetic-v2-role', key: 'super_admin', name: 'Synthetic operator',
    users: { create: { userId: f.actor.id } },
  } });
  await prisma.researchGroup.create({ data: { id: f.groupId, name: f.group, status: 'approved' } });
  await prisma.user.create({ data: {
    ...f.customer, phone: '010-5550123', institution: f.institution, institutionType: 'university',
    piLab: f.group, password: 'synthetic-stored-password', resetToken: 'synthetic-stored-reset-token',
    researchGroupMembership: { create: { groupId: f.groupId } }, creditAccount: { create: { baseLimit: 10_000 } },
  } });
  await prisma.organization.create({ data: { id: f.organizationId, name: f.institution, status: 'active', ownerUserId: f.customer.id } });
  await prisma.brand.create({ data: { id: f.brandId, name: f.brand } });
  await prisma.product.create({ data: {
    id: f.productId, brandRecordId: f.brandId, brand: f.brand, catalogNumber: f.catalogNumber,
    name: f.product, category: 'Synthetic materials', price: 100, originalPrice: 100, costPrice: 25, stockQuantity: -1,
  } });
  await prisma.inquiry.create({ data: {
    id: f.inquiryId, userId: f.customer.id, email: f.customer.email, name: f.customer.name, phone: '010-5550123',
    institution: f.institution, department: f.group, organizationId: f.organizationId, ownerScope: 'organization',
    notes: 'Please quote two authentic packs', subtotal: 200,
    inquiryItems: { create: { id: f.inquiryItemId, position: 0, productId: f.productId, catalogNumber: f.catalogNumber,
      name: f.product, quantity: 2, unitPrice: 100, lineTotal: 200, available: true, metadata: JSON.stringify({ brand: f.brand }) } },
  } });
  await prisma.businessLetterContact.create({ data: {
    id: f.contactId, companyName: f.company, contactName: f.contact, email: 'supplier@example.invalid',
    phone: '010-5550456', brandIds: JSON.stringify([f.brandId]), enabled: 1,
    updatedBy: f.actor.id, updatedAt: new Date().toISOString(),
    sourceReference: 'https://supplier.example.invalid/contact',
  } });
}

export async function seedV2Order(quote?: {
  id: string; unitPrice: number; pricingSnapshot: string | null; leadTime: string | null; metadata: string | null; quoteItemId: string;
}, orderId = fixture.orderId) {
  const f = fixture;
  const unitPrice = quote?.unitPrice ?? 100;
  const order = await prisma.order.create({ data: {
    id: orderId, customerId: f.customer.id, email: f.customer.email, status: 'pending', paymentMethod: 'bank_transfer',
    subtotal: unitPrice * 2, total: unitPrice * 2, pointsGroupId: f.groupId,
    inquiryId: quote ? f.inquiryId : null, organizationId: f.organizationId, ownerScope: 'organization',
    addressSnapshot: { create: { name: f.customer.name, phone: '010-5550123', address: 'Synthetic receiving building', institution: f.institution } },
    orderItems: { create: { id: f.orderItemId, position: 0, productId: f.productId, catalogNumber: f.catalogNumber,
      name: f.product, brand: f.brand, unitPrice, quantity: 2, leadTime: quote?.leadTime, metadata: quote?.metadata,
      pricingSnapshot: quote?.pricingSnapshot } },
  } });
  if (quote) {
    await prisma.quote.update({ where: { id: quote.id }, data: {
      status: 'accepted', acceptedAt: new Date(),
      confirmations: { create: { action: 'accept', userId: f.customer.id, email: f.customer.email,
        details: JSON.stringify({ orderId: order.id, items: [{ quoteItemId: quote.quoteItemId, orderedQuantity: 2 }] }) } },
    } });
  }
  return order;
}

export async function seedWrittenV2Offer(conditions = 'Synthetic original supplier offer') {
  const f = fixture;
  await prisma.brand.update({ where: { id: f.brandId }, data: { defaultDiscountRate: 1, supplierQuoteRequiredAbove: 50 } });
  return prisma.$transaction(async tx => {
    const prepared = await prepareSupplierQuoteReview(tx, { inquiryId: f.inquiryId, inquiryItemId: f.inquiryItemId, actor: f.actor });
    return recordSupplierQuoteReply(tx, {
      inquiryId: f.inquiryId, reviewId: prepared.reviewId, requestHash: prepared.requestHash, actor: f.actor,
      reply: { supplier: f.company, channel: 'email', reference: 'SYNTH-WRITTEN-OFFER', supplierUnitPrice: 25,
        customerUnitPrice: prepared.scope.customerPricing.finalPrice, currency: 'CNY', taxBasis: 'included',
        leadTime: 'Three days', validUntil: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        conditions, customerConditions: 'Synthetic agreed packaging' },
    });
  });
}
