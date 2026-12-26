import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { writeAuditLog } from '@/lib/audit';
import { invoiceStatus } from '@/lib/finance-workspace';
import { verifyBrainV2ActorPermissions } from '@/lib/harness-tools/brain-v2-execute';
import { BrainV2Error, brainV2Body, brainV2Id, brainV2Parse, brainV2Route } from '@/lib/harness-tools/brain-v2-route';
import { InvoiceStorageError, MAX_INVOICE_FILE_BYTES, hasEncryptedInvoiceFile, readEncryptedInvoiceFile, saveEncryptedInvoiceFile, sha256BufferHex, validateInvoiceFileBuffer } from '@/lib/invoice-storage';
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
    const runUploadTx = () => prisma.$transaction(async tx => {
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

      let alreadyStored = false;
      try {
        const existing = hasEncryptedInvoiceFile(invoice.sha256);
        if (existing.exists && existing.ext === body.ext) {
          const decrypted = readEncryptedInvoiceFile(invoice.sha256, body.ext);
          if (decrypted && sha256BufferHex(decrypted.buffer) === invoice.sha256) {
            alreadyStored = true;
          }
        }
      } catch (error) {
        if (error instanceof InvoiceStorageError) {
          throw new BrainV2Error(error.status, error.code);
        }
        throw error;
      }

      const orderNotifs = await tx.notification.findMany({
        where: {
          role: 'customer',
          type: 'invoice_issued',
          linkUrl: `/account/orders/${body.orderId}`,
        },
        select: { id: true, metadata: true },
      });
      const existingNotif = orderNotifs.some(row => {
        if (!row.metadata) return false;
        try {
          const parsed = JSON.parse(row.metadata) as { invoiceId?: unknown };
          return parsed.invoiceId === invoice.id;
        } catch {
          return false;
        }
      });
      if (!existingNotif) {
        const orderRow = await tx.order.findUniqueOrThrow({
          where: { id: body.orderId },
          select: { email: true, customerId: true },
        });
        await tx.notification.create({
          data: {
            userId: orderRow.customerId,
            email: orderRow.email,
            role: 'customer',
            type: 'invoice_issued',
            title: '电子发票已开具',
            content: `订单 ${body.orderId} 电子发票（号码 ${invoice.number}）已开具，请在订单详情页下载查看。`,
            linkUrl: `/account/orders/${body.orderId}`,
            metadata: JSON.stringify({ orderId: body.orderId, invoiceId: invoice.id, invoiceNumber: invoice.number }),
          },
        });
      }

      const existingAudit = await tx.auditLog.findFirst({
        where: {
          action: 'harness.brain.v2.invoice_uploaded',
          targetType: 'FinanceInvoice',
          targetId: invoice.id,
        },
        select: { id: true },
      });

      identity.assertCurrent();
      if (!existingAudit) {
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
      }

      if (!alreadyStored) {
        try {
          saveEncryptedInvoiceFile({ sha256: invoice.sha256, ext: body.ext, buffer });
        } catch (error) {
          if (error instanceof InvoiceStorageError) {
            throw new BrainV2Error(error.status, error.code);
          }
          throw error;
        }
      }

      return {
        invoiceId: invoice.id,
        orderId: body.orderId,
        ext: body.ext,
        sha256: invoice.sha256,
        sizeBytes: buffer.length,
        stored: true,
        alreadyStored,
      };
    });

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await runUploadTx();
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        const codeStr = typeof code === 'string' ? code : '';
        const transient = codeStr === 'P2034'
          || /^SQLITE_(?:BUSY|LOCKED)/i.test(codeStr)
          || /SQLITE_BUSY|SQLITE_LOCKED|database is locked|write conflict/i.test(String(error));
        if (!transient || attempt === 3) {
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 25 * attempt));
      }
    }
    throw new BrainV2Error(500, 'INTERNAL_ERROR');
  });
}
