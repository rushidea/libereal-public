import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireActiveSession, requireAdmin } from '@/lib/session';
import { customerCanReadOrder } from '@/lib/customer-order-access';
import { invoiceStatus } from '@/lib/finance-workspace';
import { InvoiceStorageError, readEncryptedInvoiceFile } from '@/lib/invoice-storage';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; invoiceId: string }> },
) {
  const { id, invoiceId } = await params;
  const user = await requireActiveSession();
  if (user instanceof NextResponse) return user;
  if (user.role === 'admin') {
    const admin = await requireAdmin('orders.read');
    if (admin instanceof NextResponse) return admin;
  }
  const isAdmin = user.role === 'admin';

  const order = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      ownerScope: true,
      organizationId: true,
      customerId: true,
      email: true,
    },
  });
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }
  if (!isAdmin && !(await customerCanReadOrder(user.id, order))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const invoice = await prisma.financeInvoice.findFirst({
    where: {
      id: invoiceId,
      side: 'customer',
      allocations: {
        some: {
          plan: {
            orderId: order.id,
            side: 'customer',
          },
        },
      },
    },
    include: {
      events: {
        select: { action: true, detail: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });

  if (!invoice || invoiceStatus(invoice.events) !== 'recorded') {
    return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
  }

  const uploadedAudit = await prisma.auditLog.findFirst({
    where: {
      action: 'harness.brain.v2.invoice_uploaded',
      targetType: 'FinanceInvoice',
      targetId: invoice.id,
    },
    select: { id: true },
  });
  if (!uploadedAudit) {
    return NextResponse.json({ error: 'Invoice file not uploaded' }, { status: 404 });
  }

  try {
    const file = readEncryptedInvoiceFile(invoice.sha256);
    if (!file) {
      return NextResponse.json({ error: 'Invoice file not uploaded' }, { status: 404 });
    }
    const safeNumber = invoice.number.replace(/[^A-Za-z0-9._-]+/gu, '_') || invoice.id;
    const asciiFilename = `invoice-${safeNumber}.${file.ext}`;
    const utf8Filename = encodeURIComponent(`发票-${invoice.number}.${file.ext}`)
      .replace(/['()*!]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    const contentType = file.ext === 'pdf' ? 'application/pdf' : 'application/ofd';
    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${asciiFilename}"; filename*=UTF-8''${utf8Filename}`,
        'Content-Length': String(file.buffer.byteLength),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof InvoiceStorageError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    throw error;
  }
}
