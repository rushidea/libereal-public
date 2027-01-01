import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit';
import { getAdminPermissions } from '@/lib/admin-user-permissions';
import { sendBusinessMailNow, businessMailAvailable } from '@/lib/mail';
import { enrichEmailDeliveryLogByIdempotencyKey } from '@/lib/mail-log';
import { loadSupplierQuoteScope } from '@/lib/supplier-quote-review';
import { type LetterTemplate } from '@/lib/business-letter-content';
import { LetterError, boundedText, letterHash, renderBusinessLetter, validateTemplate } from '@/lib/business-letter-render';
import { letterContactSource } from '@/lib/business-letter-contacts';

type Db = Prisma.TransactionClient | typeof prisma;
type Actor = { id: string; email: string };
type Snapshot = ReturnType<typeof renderBusinessLetter>['snapshot'] & { source: Awaited<ReturnType<typeof sourceFor>>;
  contact?: Awaited<ReturnType<typeof letterContactSource>> };
export type LetterDraft = {
  id: string; templateId: string; templateRevision: number; businessReference: string;
  snapshot: string; approvalHash: string; deliveryKey: string; status: string; origin: string; createdBy: string;
  approvedBy: string | null; approvedAt: string | null; result: string | null; createdAt: string; updatedAt: string;
};

function mailConfig() {
  return { from: process.env.BUSINESS_MAIL_FROM || '', replyTo: process.env.BUSINESS_MAIL_REPLY_TO || '',
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || process.env.AUTH_URL || '' };
}

export function previewLetterTemplate(input: Record<string, unknown>) {
  const template = { ...validateTemplate(input), id: 'unsaved-preview', revision: 0, enabled: true };
  return renderBusinessLetter(template, { to: 'recipient@example.test', businessReference: '示例业务编号', fields: {
    salutation: '业务负责人：', products: '示例产品\n示例货号 · 1 件', details: '此处展示本次沟通事项。', signature: '公司名称\n业务联系人',
  } }, mailConfig()).snapshot.message;
}

export async function listLetterTemplates(db: Db = prisma): Promise<LetterTemplate[]> {
  const rows = await db.$queryRaw<Array<Omit<LetterTemplate, 'enabled'> & { enabled: number }>>`SELECT * FROM BusinessLetterTemplate ORDER BY name, id`;
  return rows.map(row => ({ ...row, enabled: Boolean(row.enabled) }));
}

async function templateById(db: Db, id: string) {
  const rows = await db.$queryRaw<Array<Omit<LetterTemplate, 'enabled'> & { enabled: number }>>`SELECT * FROM BusinessLetterTemplate WHERE id = ${id}`;
  if (!rows[0]) throw new LetterError('模板不存在', 404);
  return { ...rows[0], enabled: Boolean(rows[0].enabled) };
}

export async function saveLetterTemplate(input: Record<string, unknown>, actor: Actor) {
  const data = validateTemplate(input);
  const id = input.id === undefined ? randomUUID() : boundedText(input.id, '模板编号', 100);
  const expected = input.id === undefined ? 0 : input.revision;
  if (!Number.isInteger(expected) || Number(expected) < 0) throw new LetterError('缺少模板版本');
  return prisma.$transaction(async db => {
    const before = input.id === undefined ? null : await templateById(db, id);
    const now = new Date().toISOString();
    if (before) {
      const count = await db.$executeRaw`UPDATE BusinessLetterTemplate SET name=${data.name}, subject=${data.subject}, body=${data.body}, enabled=${Number(data.enabled)}, revision=revision+1, updatedAt=${now} WHERE id=${id} AND revision=${Number(expected)}`;
      if (count !== 1) throw new LetterError('模板已被其他人修改，请重新加载后再保存', 409);
    } else {
      await db.$executeRaw`INSERT INTO BusinessLetterTemplate (id,name,subject,body,enabled,revision,updatedAt) VALUES (${id},${data.name},${data.subject},${data.body},${Number(data.enabled)},1,${now})`;
    }
    const after = await templateById(db, id);
    await writeAuditLog({ actorId: actor.id, actorEmail: actor.email, action: 'business_letter.template_saved',
      resource: 'content', targetType: 'BusinessLetterTemplate', targetId: id, before, after }, db);
    return after;
  });
}

async function sourceFor(db: Db, reviewId?: string) {
  if (!reviewId) return null;
  const review = await db.backgroundTask.findUnique({ where: { id: reviewId } });
  if (!review || review.type !== 'inquiry.supplier_written_quote' || review.status !== 'awaiting_human') {
    throw new LetterError('原供应商询价任务已变化，请重新核对', 409);
  }
  const payload = JSON.parse(review.payload) as { scope: { inquiryId: string; inquiryItemId: string; quantity: number }; sourceHash: string; requestHash: string };
  const current = await loadSupplierQuoteScope(db, payload.scope.inquiryId, payload.scope.inquiryItemId, payload.scope.quantity, true);
  if (current.requestHash !== payload.sourceHash) throw new LetterError('原询价商品、数量或条件已变化，请重新准备询价', 409);
  const metadata = JSON.parse(current.item.metadata || '{}');
  if (metadata.supplierQuoteRequests?.[String(payload.scope.quantity)] !== reviewId) {
    throw new LetterError('原供应商询价任务已被新一轮询价取代，请使用当前任务重新准备信函', 409);
  }
  return { reviewId, requestHash: payload.requestHash, sourceHash: current.requestHash, scope: current.scope };
}

export async function getLetterDraft(id: string, db: Db = prisma): Promise<LetterDraft> {
  const rows = await db.$queryRaw<LetterDraft[]>`SELECT * FROM BusinessLetterDraft WHERE id=${id}`;
  if (!rows[0]) throw new LetterError('信函不存在', 404);
  return rows[0];
}

export type LetterListView =
  | 'all'
  | 'needs_review'
  | 'worker_pending'
  | 'manual_pending'
  | 'accepted'
  | 'superseded'
  | 'cancelled';

export type LetterListRange = 'all' | '7d' | '30d' | '90d';

export type LetterDeliveryReceipt = {
  providerMessageId: string | null;
  status: string | null;
  webhookStatus: string | null;
  webhookUpdatedAt: string | null;
  webhookDetail: string | null;
};

export type LetterSummary = {
  id: string;
  templateId: string;
  templateRevision: number;
  businessReference: string;
  status: string;
  origin: string;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  recipientEmail: string;
  contactCompany: string | null;
  contactName: string | null;
  subject: string;
  linkedInquiryId: string | null;
  linkedReviewId: string | null;
  linkedBrand: string | null;
  linkedCatalogNumber: string | null;
  providerMessageId: string | null;
  resultError: string | null;
  webhookStatus: string | null;
  webhookUpdatedAt: string | null;
  webhookDetail: string | null;
  isSuperseded: boolean;
};

export type LetterListCounts = {
  all: number;
  needsReview: number;
  workerPending: number;
  manualPending: number;
  accepted: number;
  superseded: number;
  cancelled: number;
};

export type LetterListFilters = {
  view?: LetterListView;
  status?: string;
  origin?: 'all' | 'worker' | 'manual';
  q?: string;
  inquiryId?: string;
  range?: LetterListRange;
  includeSuperseded?: boolean;
  page?: number;
  pageSize?: number;
};

const VALID_LETTER_LIST_STATUSES = new Set([
  'draft',
  'approved',
  'sending',
  'accepted',
  'rejected',
  'unknown',
  'cancelled',
]);

const RANGE_DAYS: Record<Exclude<LetterListRange, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

function validJsonCol(col: 'd.snapshot' | 'd.result' | 'n.snapshot') {
  return col === 'd.snapshot'
    ? Prisma.sql`CASE WHEN json_valid(d.snapshot) THEN d.snapshot END`
    : col === 'n.snapshot'
      ? Prisma.sql`CASE WHEN json_valid(n.snapshot) THEN n.snapshot END`
      : Prisma.sql`CASE WHEN json_valid(d.result) THEN d.result END`;
}

function recipientEmailExpr(alias: 'd' | 'n') {
  const jsonCol = alias === 'd' ? validJsonCol('d.snapshot') : validJsonCol('n.snapshot');
  return Prisma.sql`COALESCE(LOWER(json_extract(${jsonCol}, '$.message.to[0]')), '')`;
}

function supersededExpr() {
  const dEmail = recipientEmailExpr('d');
  const nEmail = recipientEmailExpr('n');
  return Prisma.sql`(
    d.status = 'draft' AND EXISTS (
      SELECT 1 FROM BusinessLetterDraft n
      WHERE n.id <> d.id
        AND n.businessReference = d.businessReference
        AND ${nEmail} = ${dEmail}
        AND (
          n.status IN ('sending', 'accepted', 'rejected', 'unknown')
          OR (n.status IN ('draft', 'approved') AND (n.createdAt > d.createdAt OR (n.createdAt = d.createdAt AND n.id > d.id)))
        )
    )
  )`;
}

export async function listLetterDrafts() {
  return prisma.$queryRaw<LetterDraft[]>`SELECT * FROM BusinessLetterDraft ORDER BY createdAt DESC LIMIT 50`;
}

export async function listLetterSummaries(filters: LetterListFilters = {}, db: Db = prisma): Promise<{
  letters: LetterSummary[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  counts: LetterListCounts;
}> {
  const view = filters.view ?? 'all';
  const status = filters.status && VALID_LETTER_LIST_STATUSES.has(filters.status) ? filters.status : '';
  const origin = filters.origin ?? 'all';
  const query = typeof filters.q === 'string' ? filters.q.trim().slice(0, 160) : '';
  const inquiryId = typeof filters.inquiryId === 'string' ? filters.inquiryId.trim().slice(0, 160) : '';
  const range = filters.range ?? 'all';
  const includeSuperseded = Boolean(filters.includeSuperseded);
  const page = Math.max(1, Math.trunc(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(filters.pageSize ?? 20)));

  const dSnap = validJsonCol('d.snapshot');
  const dRes = validJsonCol('d.result');
  const isSupersededSql = supersededExpr();
  const notSupersededSql = Prisma.sql`NOT ${isSupersededSql}`;

  const conditions: Prisma.Sql[] = [];

  if (view === 'needs_review') {
    conditions.push(Prisma.sql`d.status IN ('sending', 'rejected', 'unknown')`);
  } else if (view === 'worker_pending') {
    conditions.push(Prisma.sql`d.origin = 'worker' AND d.status IN ('draft', 'approved')`);
    if (!includeSuperseded) conditions.push(notSupersededSql);
  } else if (view === 'manual_pending') {
    conditions.push(Prisma.sql`d.origin = 'manual' AND d.status IN ('draft', 'approved')`);
    if (!includeSuperseded) conditions.push(notSupersededSql);
  } else if (view === 'accepted') {
    conditions.push(Prisma.sql`d.status = 'accepted'`);
  } else if (view === 'superseded') {
    conditions.push(isSupersededSql);
  } else if (view === 'cancelled') {
    conditions.push(Prisma.sql`d.status = 'cancelled'`);
  } else if (!includeSuperseded && status !== 'cancelled') {
    conditions.push(Prisma.sql`d.status <> 'cancelled'`);
    conditions.push(notSupersededSql);
  }

  if (status) {
    conditions.push(Prisma.sql`d.status = ${status}`);
  }
  if (origin === 'worker' || origin === 'manual') {
    conditions.push(Prisma.sql`d.origin = ${origin}`);
  }
  if (range !== 'all') {
    const cutoffIso = new Date(Date.now() - RANGE_DAYS[range] * 86_400_000).toISOString();
    conditions.push(Prisma.sql`d.createdAt >= ${cutoffIso}`);
  }
  if (inquiryId) {
    conditions.push(
      Prisma.sql`(json_extract(${dSnap}, '$.source.scope.inquiryId') = ${inquiryId} OR d.businessReference = ${inquiryId})`,
    );
  }
  if (query) {
    const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
    conditions.push(Prisma.sql`(
      d.id = ${query}
      OR d.businessReference LIKE ${pattern} ESCAPE '\\'
      OR COALESCE(json_extract(${dSnap}, '$.message.to[0]'), '') LIKE ${pattern} ESCAPE '\\'
      OR COALESCE(json_extract(${dSnap}, '$.message.subject'), '') LIKE ${pattern} ESCAPE '\\'
      OR COALESCE(json_extract(${dSnap}, '$.contact.companyName'), '') LIKE ${pattern} ESCAPE '\\'
      OR COALESCE(json_extract(${dSnap}, '$.contact.contactName'), '') LIKE ${pattern} ESCAPE '\\'
      OR COALESCE(json_extract(${dSnap}, '$.source.scope.inquiryId'), '') LIKE ${pattern} ESCAPE '\\'
      OR COALESCE(json_extract(${dSnap}, '$.source.scope.brand'), '') LIKE ${pattern} ESCAPE '\\'
      OR COALESCE(json_extract(${dSnap}, '$.source.scope.catalogNumber'), '') LIKE ${pattern} ESCAPE '\\'
      OR COALESCE(json_extract(${dRes}, '$.providerMessageId'), '') LIKE ${pattern} ESCAPE '\\'
    )`);
  }

  const whereSql = conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;
  const offset = (page - 1) * pageSize;

  type RawSummaryRow = Omit<LetterSummary, 'isSuperseded'> & { isSuperseded: number | bigint };
  type RawCountRow = { total: number | bigint };
  type RawBucketRow = {
    allCount: number | bigint | null;
    needsReviewCount: number | bigint | null;
    workerPendingCount: number | bigint | null;
    manualPendingCount: number | bigint | null;
    acceptedCount: number | bigint | null;
    supersededCount: number | bigint | null;
    cancelledCount: number | bigint | null;
  };

  const [rows, totalRows, bucketRows] = await Promise.all([
    db.$queryRaw<RawSummaryRow[]>`
      SELECT
        d.id,
        d.templateId,
        d.templateRevision,
        d.businessReference,
        d.status,
        d.origin,
        d.createdBy,
        d.approvedBy,
        d.approvedAt,
        d.createdAt,
        d.updatedAt,
        COALESCE(json_extract(${dSnap}, '$.message.to[0]'), '') AS recipientEmail,
        json_extract(${dSnap}, '$.contact.companyName') AS contactCompany,
        json_extract(${dSnap}, '$.contact.contactName') AS contactName,
        COALESCE(json_extract(${dSnap}, '$.message.subject'), '') AS subject,
        json_extract(${dSnap}, '$.source.scope.inquiryId') AS linkedInquiryId,
        json_extract(${dSnap}, '$.source.reviewId') AS linkedReviewId,
        json_extract(${dSnap}, '$.source.scope.brand') AS linkedBrand,
        json_extract(${dSnap}, '$.source.scope.catalogNumber') AS linkedCatalogNumber,
        json_extract(${dRes}, '$.providerMessageId') AS providerMessageId,
        json_extract(${dRes}, '$.error') AS resultError,
        CASE WHEN ${isSupersededSql} THEN 1 ELSE 0 END AS isSuperseded
      FROM BusinessLetterDraft d
      ${whereSql}
      ORDER BY d.createdAt DESC, d.id DESC
      LIMIT ${pageSize} OFFSET ${offset}
    `,
    db.$queryRaw<RawCountRow[]>`
      SELECT COUNT(*) AS total
      FROM BusinessLetterDraft d
      ${whereSql}
    `,
    db.$queryRaw<RawBucketRow[]>`
      SELECT
        COALESCE(SUM(CASE WHEN d.status <> 'cancelled' AND ${notSupersededSql} THEN 1 ELSE 0 END), 0) AS allCount,
        COALESCE(SUM(CASE WHEN d.status IN ('sending', 'rejected', 'unknown') THEN 1 ELSE 0 END), 0) AS needsReviewCount,
        COALESCE(SUM(CASE WHEN d.origin = 'worker' AND d.status IN ('draft', 'approved') AND ${notSupersededSql} THEN 1 ELSE 0 END), 0) AS workerPendingCount,
        COALESCE(SUM(CASE WHEN d.origin = 'manual' AND d.status IN ('draft', 'approved') AND ${notSupersededSql} THEN 1 ELSE 0 END), 0) AS manualPendingCount,
        COALESCE(SUM(CASE WHEN d.status = 'accepted' THEN 1 ELSE 0 END), 0) AS acceptedCount,
        COALESCE(SUM(CASE WHEN ${isSupersededSql} THEN 1 ELSE 0 END), 0) AS supersededCount,
        COALESCE(SUM(CASE WHEN d.status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelledCount
      FROM BusinessLetterDraft d
    `,
  ]);

  const total = Number(totalRows[0]?.total ?? 0);
  const buckets = bucketRows[0];

  const providerMessageIds = Array.from(new Set(
    rows
      .map((row) => (typeof row.providerMessageId === 'string' && row.providerMessageId.trim() ? row.providerMessageId.trim() : null))
      .filter((value): value is string => value !== null),
  ));
  const sentDraftIds = Array.from(new Set(
    rows
      .filter((row) => Boolean(row.providerMessageId) || ['accepted', 'sending', 'unknown'].includes(row.status))
      .map((row) => row.id),
  ));

  type ReceiptEntry = {
    webhookStatus: string | null;
    webhookUpdatedAt: Date | null;
    webhookDetail: string | null;
  };
  const byMessageId = new Map<string, ReceiptEntry>();
  const byDraftId = new Map<string, ReceiptEntry>();

  if (providerMessageIds.length > 0 || sentDraftIds.length > 0) {
    const orClauses: Prisma.EmailDeliveryLogWhereInput[] = [];
    if (providerMessageIds.length > 0) {
      orClauses.push({ providerMessageId: { in: providerMessageIds } });
    }
    if (sentDraftIds.length > 0) {
      orClauses.push({ targetType: 'BusinessLetterDraft', targetId: { in: sentDraftIds } });
    }
    const logRows = await db.emailDeliveryLog.findMany({
      where: { OR: orClauses },
      orderBy: [{ webhookUpdatedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        providerMessageId: true,
        targetId: true,
        webhookStatus: true,
        webhookUpdatedAt: true,
        webhookDetail: true,
      },
    });
    for (const log of logRows) {
      if (log.providerMessageId && !byMessageId.has(log.providerMessageId)) {
        byMessageId.set(log.providerMessageId, log);
      }
      if (log.targetId && !byDraftId.has(log.targetId)) {
        byDraftId.set(log.targetId, log);
      }
    }
  }

  return {
    letters: rows.map((row) => {
      const receipt = (row.providerMessageId ? byMessageId.get(row.providerMessageId) : undefined)
        ?? byDraftId.get(row.id);
      return {
        ...row,
        templateRevision: Number(row.templateRevision),
        webhookStatus: receipt?.webhookStatus ?? null,
        webhookUpdatedAt: receipt?.webhookUpdatedAt ? receipt.webhookUpdatedAt.toISOString() : null,
        webhookDetail: receipt?.webhookDetail ?? null,
        isSuperseded: Boolean(row.isSuperseded),
      };
    }),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    counts: {
      all: Number(buckets?.allCount ?? 0),
      needsReview: Number(buckets?.needsReviewCount ?? 0),
      workerPending: Number(buckets?.workerPendingCount ?? 0),
      manualPending: Number(buckets?.manualPendingCount ?? 0),
      accepted: Number(buckets?.acceptedCount ?? 0),
      superseded: Number(buckets?.supersededCount ?? 0),
      cancelled: Number(buckets?.cancelledCount ?? 0),
    },
  };
}

export async function getLetterDeliveryReceipt(
  draft: LetterDraft,
  db: Db = prisma,
): Promise<LetterDeliveryReceipt | null> {
  let providerMessageId: string | null = null;
  if (draft.result) {
    try {
      const parsed = JSON.parse(draft.result) as { providerMessageId?: unknown };
      if (typeof parsed.providerMessageId === 'string' && parsed.providerMessageId.trim()) {
        providerMessageId = parsed.providerMessageId.trim();
      }
    } catch {
      providerMessageId = null;
    }
  }

  if (!providerMessageId && !['accepted', 'sending', 'unknown'].includes(draft.status)) {
    return null;
  }

  const orClauses: Prisma.EmailDeliveryLogWhereInput[] = [];
  if (providerMessageId) {
    orClauses.push({ providerMessageId });
  }
  orClauses.push({ targetType: 'BusinessLetterDraft', targetId: draft.id });

  const log = await db.emailDeliveryLog.findFirst({
    where: { OR: orClauses },
    orderBy: [{ webhookUpdatedAt: 'desc' }, { createdAt: 'desc' }],
    select: {
      providerMessageId: true,
      status: true,
      webhookStatus: true,
      webhookUpdatedAt: true,
      webhookDetail: true,
    },
  });

  if (!log) return null;
  return {
    providerMessageId: log.providerMessageId ?? providerMessageId,
    status: log.status ?? null,
    webhookStatus: log.webhookStatus ?? null,
    webhookUpdatedAt: log.webhookUpdatedAt ? log.webhookUpdatedAt.toISOString() : null,
    webhookDetail: log.webhookDetail ?? null,
  };
}

/** Manual and worker preparation share this exact path. Preparation never approves or sends. */
export async function prepareBusinessLetter(input: {
  templateId: string; templateRevision: number; to: unknown; fields: unknown; businessReference: unknown; reviewId?: string;
  contactId?: unknown; contactRevision?: unknown;
}, actor: Actor, origin: 'manual' | 'worker' = 'manual') {
  if (origin === 'worker' && !input.reviewId) throw new LetterError('自动准备信函须关联原业务任务');
  return prisma.$transaction(async db => {
    const template = await templateById(db, boundedText(input.templateId, '模板编号', 100));
    if (template.revision !== input.templateRevision) throw new LetterError('模板已更新，请重新选择并预览', 409);
    const source = await sourceFor(db, input.reviewId ? boundedText(input.reviewId, '原询价任务', 100) : undefined);
    const fields = input.fields && typeof input.fields === 'object' && !Array.isArray(input.fields) ? input.fields : {};
    const renderingInput = source ? { ...input, fields: { ...fields,
      products: `${source.scope.brand}\n${source.scope.name}\n货号：${source.scope.catalogNumber}\n${source.scope.specification ? `规格：${source.scope.specification}\n` : ''}数量：${source.scope.quantity}`,
    } } : input;
    const rendered = renderBusinessLetter(template, renderingInput, mailConfig());
    const contact = input.contactId === undefined ? undefined : await letterContactSource(db, input.contactId, input.contactRevision, input.to);
    const snapshot: Snapshot = { ...rendered.snapshot, source, ...(contact ? { contact } : {}) };
    const approvalHash = letterHash(snapshot);
    const deliveryKey = letterHash(snapshot.message);
    const previousSend = await db.$queryRaw<LetterDraft[]>`SELECT * FROM BusinessLetterDraft WHERE deliveryKey=${deliveryKey} AND status IN ('sending','accepted','rejected','unknown') LIMIT 1`;
    if (previousSend[0]) return previousSend[0];
    const now = new Date().toISOString();
    const id = randomUUID();
    // The unique content identity is shared by manual/worker callers and survives retries.
    const added = await db.$executeRaw`INSERT OR IGNORE INTO BusinessLetterDraft
      (id,templateId,templateRevision,businessReference,snapshot,approvalHash,deliveryKey,status,origin,createdBy,createdAt,updatedAt)
      VALUES (${id},${template.id},${template.revision},${snapshot.businessReference},${JSON.stringify(snapshot)},${approvalHash},${deliveryKey},'draft',${origin},${actor.id},${now},${now})`;
    if (added) await writeAuditLog({ actorId: actor.id, actorEmail: actor.email, action: 'business_letter.prepared', resource: 'inquiries',
      targetType: 'BusinessLetterDraft', targetId: id, after: { approvalHash, templateId: template.id, revision: template.revision, origin } }, db);
    const rows = await db.$queryRaw<LetterDraft[]>`SELECT * FROM BusinessLetterDraft WHERE approvalHash=${approvalHash}`;
    return rows[0];
  });
}

async function validateSnapshot(db: Db, draft: LetterDraft) {
  const snapshot = JSON.parse(draft.snapshot) as Snapshot;
  if (letterHash(snapshot) !== draft.approvalHash || letterHash(snapshot.message) !== draft.deliveryKey) throw new LetterError('预览内容校验失败', 409);
  const template = await templateById(db, draft.templateId);
  if (template.revision !== draft.templateRevision || !template.enabled) throw new LetterError('模板已修改或停用，请重新预览确认', 409);
  const source = await sourceFor(db, snapshot.source?.reviewId);
  const contact = snapshot.contact ? await letterContactSource(db, snapshot.contact.id, snapshot.contact.revision, snapshot.message.to[0]) : undefined;
  const regenerated = renderBusinessLetter(template, { to: snapshot.message.to[0], fields: snapshot.fields, businessReference: snapshot.businessReference }, mailConfig());
  if (letterHash({ ...regenerated.snapshot, source, ...(contact ? { contact } : {}) }) !== draft.approvalHash) throw new LetterError('业务、联系人、发件配置或模板已变化，请重新预览确认', 409);
  return snapshot;
}

async function requireCurrentSender(db: Db, id: string) {
  const user = await db.user.findUnique({ where: { id } });
  if (!user || user.role !== 'admin' || user.isFrozen || user.approvalStatus !== 'approved'
    || !(await getAdminPermissions(user)).includes('inquiries.write')) throw new LetterError('当前账号没有商务发函权限', 403);
  return user;
}

export async function approveBusinessLetter(id: string, approvalHash: string, actor: Actor) {
  return prisma.$transaction(async db => {
    await requireCurrentSender(db, actor.id);
    const draft = await getLetterDraft(id, db);
    if (draft.approvalHash !== approvalHash) throw new LetterError('请确认当前完整预览', 409);
    if (draft.status !== 'draft') return draft;
    await validateSnapshot(db, draft);
    const now = new Date().toISOString();
    const n = await db.$executeRaw`UPDATE BusinessLetterDraft SET status='approved',approvedBy=${actor.id},approvedAt=${now},updatedAt=${now} WHERE id=${id} AND status='draft' AND approvalHash=${approvalHash}`;
    if (n !== 1) throw new LetterError('信函状态已变化，请刷新', 409);
    await writeAuditLog({ actorId: actor.id, actorEmail: actor.email, action: 'business_letter.approved', resource: 'inquiries',
      targetType: 'BusinessLetterDraft', targetId: id, after: { approvalHash, templateRevision: draft.templateRevision } }, db);
    return getLetterDraft(id, db);
  });
}

/** Both the manual route and existing email worker dispatch only an approved immutable snapshot. */
export async function dispatchApprovedBusinessLetter(id: string) {
  if (!businessMailAvailable()) {
    throw new LetterError('商务发信尚未启用，已确认信函会保留', 503);
  }
  const claim = await prisma.$transaction(async db => {
    const draft = await getLetterDraft(id, db);
    if (draft.status !== 'approved') return null;
    if (!draft.approvedBy) throw new LetterError('缺少人工发送确认', 409);
    await requireCurrentSender(db, draft.approvedBy);
    const snapshot = await validateSnapshot(db, draft);
    const previousSend = await db.$queryRaw<LetterDraft[]>`SELECT * FROM BusinessLetterDraft WHERE deliveryKey=${draft.deliveryKey} AND status IN ('sending','accepted','rejected','unknown') LIMIT 1`;
    if (previousSend[0]) throw new LetterError('相同内容的信函已有发送记录，请先核对原记录，勿重复发送', 409);
    const now = new Date().toISOString();
    const claimed = await db.$executeRaw`UPDATE BusinessLetterDraft SET status='sending',updatedAt=${now} WHERE id=${id} AND status='approved'`;
    return claimed === 1 ? { draft, snapshot } : null;
  });
  if (!claim) return getLetterDraft(id);
  // Claim is committed before network I/O. A crash leaves 'sending', never an automatic resend.
  const idempotencyKey = `business-letter-${claim.draft.deliveryKey}`;
  const result = await sendBusinessMailNow(claim.snapshot.message, idempotencyKey);
  await enrichEmailDeliveryLogByIdempotencyKey(idempotencyKey, {
    targetType: 'BusinessLetterDraft',
    targetId: id,
    actorId: claim.draft.approvedBy,
  });
  const status = result.ok && !result.skipped && result.deliveryState === 'accepted' && result.providerMessageId ? 'accepted'
    : result.deliveryState === 'rejected' || result.deliveryState === 'not_sent' ? 'rejected' : 'unknown';
  return prisma.$transaction(async db => {
    const now = new Date().toISOString();
    await db.$executeRaw`UPDATE BusinessLetterDraft SET status=${status},result=${JSON.stringify(result)},updatedAt=${now} WHERE id=${id} AND status='sending'`;
    await writeAuditLog({ actorId: claim.draft.approvedBy, action: 'business_letter.delivery_result', resource: 'inquiries',
      targetType: 'BusinessLetterDraft', targetId: id, after: { approvalHash: claim.draft.approvalHash, status, result } }, db);
    return getLetterDraft(id, db);
  });
}

export async function cancelBusinessLetterDraft(id: string, actor: Actor, reason?: string) {
  const cleanId = boundedText(id, '信函编号', 100);
  const cleanReason = reason ? boundedText(reason, '作废原因', 500, false) : '';
  return prisma.$transaction(async db => {
    await requireCurrentSender(db, actor.id);
    const draft = await getLetterDraft(cleanId, db);
    if (draft.status !== 'draft') {
      throw new LetterError('仅未确认的草稿可作废，已确认或已尝试发送的记录不支持作废', 409);
    }
    const now = new Date().toISOString();
    const updated = await db.$executeRaw`UPDATE BusinessLetterDraft SET status='cancelled', updatedAt=${now} WHERE id=${cleanId} AND status='draft'`;
    if (updated !== 1) throw new LetterError('信函状态已变化，请刷新后核对', 409);
    await writeAuditLog({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'business_letter.draft_cancelled',
      resource: 'inquiries',
      targetType: 'BusinessLetterDraft',
      targetId: cleanId,
      before: { status: draft.status, businessReference: draft.businessReference },
      after: { status: 'cancelled' },
      reason: cleanReason || undefined,
    }, db);
    return getLetterDraft(cleanId, db);
  });
}
