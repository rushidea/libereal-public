import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import { consumeSecurityStepUpGrant } from '@/lib/security/security-step-up';
import { writeAuditLog } from '@/lib/audit';
import { adjustInventoryBatch, editSupplierInventory, receiveInventoryBatch, setActualInventory, setInboundInventory,
  syncSupplierInventory, type Adjustment, type Receipt, type SupplierRecord } from '@/lib/inventory';
import { maxUploadBytes, parseSupplierFile } from '@/lib/inventory/supplier-file';
import { accountDetail, ownInventory, supplierInventory, transactions } from './queries';

const messages: Record<string, string> = {
  INVALID_BATCH_RECEIPT: '请填写有效的批号和入库类型', INVALID_INVENTORY_QUANTITY: '库存数量无效',
  INVENTORY_BELOW_RESERVED: '库存不能低于已预占数量', EXPIRED_BATCH: '该批次已过期，请明确选择隔离入库',
  BATCH_ADJUSTMENT_REQUIRED: '已有批次，请按批次盘点', BATCH_EXPIRY_MISMATCH: '同一批号的有效期不一致',
  INVALID_EXPIRY_DATE: '有效期无效', BATCH_NOT_FOUND: '批次不存在', INVENTORY_VARIANT_NOT_FOUND: '规格与商品不匹配',
  INVENTORY_PRODUCT_NOT_FOUND: '商品不存在', INVALID_SYNC_RECORD: '请检查品牌、货号和厂家货态',
  INVALID_SUPPLIER_STATUS: '厂家货态无效', INVALID_STOCK_MODE: '库存模式无效', DUPLICATE_SYNC_RECORD: '同一品牌和货号重复',
};
function failure(error: unknown) {
  const code = error instanceof SyntaxError ? 'INVALID_REQUEST' : error instanceof Error ? error.message : '';
  if (!/^(INVALID_[A-Z_]+|[A-Z_]+_NOT_FOUND)$/.test(code) && !Object.hasOwn(messages, code)) {
    return NextResponse.json({ error: '库存操作失败' }, { status: 500 });
  }
  const status = code.endsWith('_NOT_FOUND') ? 404
    : ['INVENTORY_BELOW_RESERVED', 'BATCH_ADJUSTMENT_REQUIRED', 'BATCH_EXPIRY_MISMATCH'].includes(code) ? 409 : 400;
  return NextResponse.json({ code, error: messages[code] || '库存请求参数无效' }, { status });
}

export async function read(req: NextRequest, view: 'own' | 'supplier' | 'transactions') {
  const admin = await requireAdmin('inventory.read');
  if (admin instanceof NextResponse) return admin;
  const params = new URL(req.url).searchParams;
  try {
    if (view === 'supplier') return NextResponse.json(await supplierInventory(params));
    if (view === 'transactions') return NextResponse.json(await transactions(params));
    const id = params.get('accountId')?.trim();
    if (!id) return NextResponse.json(await ownInventory(params));
    const account = await accountDetail(id, params);
    return account ? NextResponse.json({ account }) : NextResponse.json({ error: '库存账户不存在' }, { status: 404 });
  } catch (error) { return failure(error); }
}

function required(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('INVALID_REQUEST');
  return value.trim();
}
function parseDate(value: unknown) {
  if (value === undefined || value === null) return value;
  const date = new Date(required(value));
  if (!Number.isFinite(date.getTime())) throw new Error('INVALID_EXPIRY_DATE');
  return date;
}

type Operation = 'receipt' | 'adjust' | 'batch' | 'supplier' | 'sync';
export async function write(req: NextRequest, operation: Operation) {
  try {
    const multipart = req.headers.get('content-type')?.includes('multipart/form-data');
    if (Number(req.headers.get('content-length')) > maxUploadBytes + 65536) throw new Error('INVALID_FILE_SIZE');
    const form = multipart ? await req.formData() : null;
    const body = form ? Object.fromEntries(form) : await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('INVALID_REQUEST');
    const token = typeof body.stepUpToken === 'string' ? body.stepUpToken.trim() : req.headers.get('x-step-up-token') || undefined;
    const admin = await requireAdmin('inventory.write', { token, action: 'admin_sensitive' });
    if (admin instanceof NextResponse) return admin;
    if (token && (!admin.sessionId || !await consumeSecurityStepUpGrant(token, { userId: admin.id, sessionId: admin.sessionId, action: 'admin_sensitive' }))) {
      return NextResponse.json({ error: '安全验证已失效，请重新验证' }, { status: 403 });
    }
    const actorId = admin.id;
    if (operation === 'sync') {
      const source = required(body.source);
      const preview = body.dryRun ?? body.preview ?? false;
      if (typeof preview !== 'boolean' && !(form && ['true', 'false'].includes(preview))) throw new Error('INVALID_PREVIEW');
      const dryRun = preview === true || preview === 'true';
      let records: SupplierRecord[] = body.records;
      if (form) {
        const file = form.get('file');
        if (!file || typeof file === 'string' || file.size > maxUploadBytes) throw new Error('INVALID_FILE_SIZE');
        records = await parseSupplierFile(file.name, Buffer.from(await file.arrayBuffer()));
      }
      return NextResponse.json(await syncSupplierInventory(prisma, records, { source, actorId, dryRun }));
    }
    const reason = body.reason == null || body.reason === '' ? undefined : required(body.reason);
    const result = await prisma.$transaction(async tx => {
      if (operation === 'batch' || (operation === 'adjust' && body.batchId !== undefined)) {
        const batchId = required(body.batchId);
        const before = await tx.inventoryBatch.findUnique({ where: { id: batchId } });
        const adjusted = await adjustInventoryBatch(tx, {
          batchId, actorId, reason, action: required(body.action) as Adjustment['action'], quantity: body.quantity,
          expiryDate: parseDate(body.expiryDate), quarantined: body.quarantined,
        });
        await writeAuditLog({ actorId, action: 'inventory.batch.' + body.action, resource: 'inventory',
          targetType: 'InventoryBatch', targetId: batchId, before, after: adjusted.batch, reason }, tx);
        return adjusted;
      }
      const productId = required(body.productId);
      const variantId = body.variantId == null ? null : required(body.variantId);
      if (operation === 'supplier') return { account: await editSupplierInventory(tx, productId, variantId, body, actorId) };
      const change = { productId, variantId, actorId, reason };
      const before = await tx.inventoryAccount.findFirst({ where: { productId, variantId } });
      if (operation === 'receipt') {
        const received = await receiveInventoryBatch(tx, {
          ...change, batchNumber: required(body.batchNumber), quantity: body.quantity,
          receiptType: body.receiptType as Receipt['receiptType'], supplierRef: body.supplierRef == null ? undefined : required(body.supplierRef),
          expiryDate: parseDate(body.expiryDate), allowQuarantinedExpired: body.allowQuarantinedExpired === true,
        });
        await writeAuditLog({ actorId, action: 'inventory.batch.receipt', resource: 'inventory',
          targetType: 'InventoryBatch', targetId: received.batch.id, before, after: received, reason }, tx);
        return received;
      }
      if (body.actualQuantity === undefined && body.inboundQuantity === undefined) throw new Error('INVALID_REQUEST');
      if (body.actualQuantity !== undefined) await setActualInventory(tx, { ...change, actualQuantity: body.actualQuantity });
      if (body.inboundQuantity !== undefined) await setInboundInventory(tx, { ...change, quantity: body.inboundQuantity });
      const account = await tx.inventoryAccount.findFirstOrThrow({ where: { productId, variantId } });
      await writeAuditLog({ actorId, action: 'inventory.adjust', resource: 'inventory', targetType: 'InventoryAccount',
        targetId: account.id, before, after: account, reason }, tx);
      return { account };
    });
    return NextResponse.json(result, { status: operation === 'receipt' ? 201 : 200 });
  } catch (error) { return failure(error); }
}
