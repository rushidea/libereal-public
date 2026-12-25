import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { writeAuditLog } from '@/lib/audit';
import { invoiceStatus } from '@/lib/finance-workspace';
import { verifyBrainV2ActorPermissions } from '@/lib/harness-tools/brain-v2-execute';
import { BrainV2Error, brainV2Body, brainV2Id, brainV2Parse, brainV2Route } from '@/lib/harness-tools/brain-v2-route';
import { InvoiceStorageError, MAX_INVOICE_FILE_BYTES, saveEncryptedInvoiceFile, sha256BufferHex, validateInvoiceFileBuffer } from '@/lib/invoice-storage';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const MAX_UPLOAD_JSON_BYTES = 14 * 1024 * 1024;
const uploadBodySchema = z.strictObject({
  orderId: brainV2Id,
  ext: z.enum(['pdf', 'ofd']),
  contentBase64: z.string().min(1).max(MAX_UPLOAD_JSON_BYTES),
});

export function POST(
  request: NextRequest,
  { params }: { params: Promise<{ invoiceId: string }> },
) {
  return brainV2Route(request, 'harness.brain.v2.execute', 'upload-invoice', async identity => {
    const invoiceId = brainV2Parse(brainV2Id, (await params).invoiceId);
    const body = brainV2Parse(uploadBodySchema, await brainV2Body(request, MAX_UPLOAD_JSON_BYTES));

    const policy = identity.client.brainV2;
    if (!policy || !identity.client.scopes.includes('harness.brain.v2.execute')) {
      throw new BrainV2Error(403, 'BRAIN_V2_FORBIDDEN');
    }
    if (!policy.financeExecute && !policy.orderIds?.includes(body.orderId)) {
      throw new BrainV2Error(403, 'BRAIN_V2_TARGET_FORBIDDEN');
    }

    const normalizedBase64 = body.contentBase64.replace(/\s+/g, '');
    if (!normalizedBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalizedBase64)) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    const buffer = Buffer.from(normalizedBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_INVOICE_FILE_BYTES) {
      throw new BrainV2Error(413, 'BRAIN_V2_BODY_TOO_LARGE');
    }

    try {
      validateInvoiceFileBuffer(buffer, body.ext);
    } catch (error) {
      if (error instanceof InvoiceStorageError) {
        throw new BrainV2Error(error.status, error.code);
      }
      throw error;
    }

    const actualSha256 = sha256BufferHex(buffer);

    return prisma.$transaction(async tx => {
      const actor = await verifyBrainV2ActorPermissions(tx, policy.actorId, ['finance.read', 'finance.write']);
      const invoice = await tx.financeInvoice.findUnique({
        where: { id: invoiceId },
        include: {
          allocations: {
            include: { plan: { select: { orderId: true, side: true } } },
          },
          events: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { action: true, detail: true },
          },
        },
      });
      if (!invoice || invoice.side !== 'customer'
        || !invoice.allocations.some(row => row.plan.orderId === body.orderId && row.plan.side === 'customer')) {
        throw new BrainV2Error(404, 'BRAIN_V2_INVOICE_NOT_FOUND');
      }
      if (invoiceStatus(invoice.events) === 'voided') {
        throw new BrainV2Error(409, 'BRAIN_V2_INVOICE_VOIDED');
      }
      if (actualSha256 !== invoice.sha256) {
        throw new BrainV2Error(409, 'BRAIN_V2_INVOICE_HASH_MISMATCH');
      }

      try {
        saveEncryptedInvoiceFile({ sha256: invoice.sha256, ext: body.ext, buffer });
      } catch (error) {
        if (error instanceof InvoiceStorageError) {
          throw new BrainV2Error(error.status, error.code);
        }
        throw error;
      }

      identity.assertCurrent();
      await writeAuditLog({
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'harness.brain.v2.invoice_uploaded',
        resource: 'harness_brain_v2',
        targetType: 'FinanceInvoice',
        targetId: invoice.id,
        after: { orderId: body.orderId, invoiceId: invoice.id, ext: body.ext, sha256: invoice.sha256, sizeBytes: buffer.length },
        metadata: { actorType: 'harness_machine', machineIdentityId: identity.client.clientId, region: identity.region },
      }, tx);

      return {
        invoiceId: invoice.id,
        orderId: body.orderId,
        ext: body.ext,
        sha256: invoice.sha256,
        sizeBytes: buffer.length,
        stored: true,
      };
    });
  });
}
