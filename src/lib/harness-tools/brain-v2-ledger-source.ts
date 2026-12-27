import { constants } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { dateKey, dayMilliseconds } from './brain-board-contract';
import { brainV2WechatDraftVersion, listWechatDraftRecords } from './brain-v2-wave3-helpers';

export type LedgerPage = { page: number; limit: number };
export const ledgerOffset = ({ page, limit }: LedgerPage) => (page - 1) * limit;
export const ledgerTake = (page: LedgerPage) => ({ skip: ledgerOffset(page), take: page.limit + 1 });
export function ledgerPage<T>(rows: T[], { page, limit }: LedgerPage, skip = 0) {
  return { page, limit, rows: rows.slice(skip, skip + limit), hasMore: rows.length > skip + limit };
}
export const ledgerRecent = [{ createdAt: 'desc' }, { id: 'asc' }] as const;
export const cents = (value: number) => Math.round(value * 100);
export const midnightShanghai = (day: string) => Date.parse(day + 'T00:00:00+08:00');
export function isLedgerDate(value: string) {
  const timestamp = midnightShanghai(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(timestamp) && dateKey(timestamp) === value;
}

export const openReceivable = { status: { in: ['open', 'overdue'] } };
export const ledgerTaskStatuses = ['pending', 'running', 'awaiting_human', 'order_ready', 'failed'];
export const ledgerTaskTitles = {
  delivery: '发送消息与催办提醒',
  mail: '供应商来信复核',
  inquiry: '复核询价与报价',
  order_purchase: '订单与采购待办',
  finance_after_sale: '财务与售后复核',
  system: '后台系统任务',
};

export function ledgerTaskCategory(type: string): keyof typeof ledgerTaskTitles {
  if (['email.send', 'sms.send', 'order.reminder'].includes(type) || type.startsWith('delivery.')) return 'delivery';
  if (/^(supplier_mail[._]|mail\.)/.test(type) || type.includes('supplier_mail')) return 'mail';
  if (/^(inquiry\.|harness\.brain\.review\.prepare_(quote|supplier_review))/.test(type)) return 'inquiry';
  if (/^(finance\.|after_sale\.|harness\.brain\.review\.prepare_(finance|after_sale))/.test(type)) return 'finance_after_sale';
  if (/^(order\.|purchase\.|fulfillment\.|harness\.brain\.review\.prepare_)/.test(type)) return 'order_purchase';
  return 'system';
}

export const orderInstitutionSelect = {
  organization: { select: { name: true } },
  addressSnapshot: { select: { institution: true } },
  customer: { select: { institutionName: true, institution: true } },
} satisfies Prisma.OrderSelect;
type OrderInstitution = Prisma.OrderGetPayload<{ select: typeof orderInstitutionSelect }>;

export function orderInstitution(order: OrderInstitution) {
  return order.organization?.name || order.addressSnapshot?.institution
    || order.customer?.institutionName || order.customer?.institution || '';
}

export function jsonField(column: Prisma.Sql, path: string) {
  return Prisma.sql`json_extract(CASE WHEN json_valid(${column}) THEN ${column} END, ${path})`;
}

export function storedDate(value: string | number | bigint | null) {
  if (value === null) return null;
  const date = new Date(typeof value === 'bigint' ? Number(value) : value);
  return Number.isFinite(date.getTime()) ? date : null;
}

export async function readLedgerInvoiceFollowups(tx: Prisma.TransactionClient) {
  const nextReview = jsonField(Prisma.sql`event.detail`, '$.operation.nextReviewAt');
  return tx.$queryRaw<Array<{ id: string; planId: string; orderId: string; nextReviewAt: string }>>`
    WITH followups AS (
      SELECT event.id, event.planId, event.orderId, ${nextReview} AS nextReviewAt,
        ROW_NUMBER() OVER (PARTITION BY event.planId ORDER BY event.createdAt DESC, event.id DESC) AS position
      FROM FinanceEvent event
      WHERE event.action = 'chase_invoice' AND event.planId IS NOT NULL
    )
    SELECT id, planId, orderId, nextReviewAt FROM followups
    WHERE position = 1 AND typeof(nextReviewAt) = 'text'
  `;
}

export async function readLedgerWechat(db: Pick<Prisma.TransactionClient, 'transientEntry'> = prisma) {
  const content = join(process.cwd(), 'content');
  const directory = join(content, 'wechat');
  let entries: import('node:fs').Dirent[] = [];
  try {
    if ((await lstat(content)).isDirectory() && (await lstat(directory)).isDirectory()) {
      entries = await readdir(directory, { withFileTypes: true });
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const repoArticles = await Promise.all(entries.filter(entry => entry.isFile() && /^\d{3,}-[a-z0-9-]+\.md$/.test(entry.name))
    .map(async entry => {
      const file = await open(join(directory, entry.name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        if (!(await file.stat()).isFile()) return null;
        const buffer = Buffer.alloc(8_192);
        const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
        const header = /^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(buffer.toString('utf8', 0, bytesRead));
        if (!header) return null;
        const fields = new Map<string, string>();
        for (const line of header[1].split(/\r?\n/)) {
          const field = /^(title|date|scheduledDate|publishedDate|summary|issue|cover|wechatUrl):\s*(.*?)\s*$/.exec(line);
          if (field) fields.set(field[1], field[2].replace(/^(["'])(.*)\1$/, '$2'));
        }
        const scheduled = fields.get('scheduledDate') ?? fields.get('date') ?? '';
        const published = fields.get('publishedDate') ?? '';
        const scheduledDate = isLedgerDate(scheduled) ? scheduled : null;
        const publishedDate = isLedgerDate(published) ? published : null;
        const status = publishedDate ? 'published' as const : scheduledDate ? 'scheduled' as const : 'draft' as const;
        return {
          slug: entry.name.slice(0, -3),
          title: (fields.get('title') ?? '').slice(0, 200),
          scheduledDate,
          publishedDate,
          status,
          source: 'repo_file' as const,
          summary: (fields.get('summary') ?? '').slice(0, 500),
          issue: (fields.get('issue') ?? '').slice(0, 40),
          cover: (fields.get('cover') ?? '').slice(0, 500),
          wechatUrl: (fields.get('wechatUrl') ?? '').slice(0, 500),
          expectedVersion: null as string | null,
        };
      } finally {
        await file.close();
      }
    }));
  const drafts = await listWechatDraftRecords(db);
  const bySlug = new Map<string, {
    slug: string;
    title: string;
    scheduledDate: string | null;
    publishedDate: string | null;
    status: 'published' | 'scheduled' | 'draft';
    source: 'repo_file' | 'db_draft';
    summary: string;
    issue: string;
    cover: string;
    wechatUrl: string;
    expectedVersion: string | null;
  }>();
  for (const article of repoArticles) {
    if (article) bySlug.set(article.slug, article);
  }
  for (const draft of drafts) {
    const status = draft.publishedDate ? 'published' as const : draft.scheduledDate ? 'scheduled' as const : 'draft' as const;
    bySlug.set(draft.slug, {
      slug: draft.slug,
      title: draft.title.slice(0, 200),
      scheduledDate: draft.scheduledDate,
      publishedDate: draft.publishedDate,
      status,
      source: 'db_draft',
      summary: draft.summary.slice(0, 500),
      issue: draft.issue.slice(0, 40),
      cover: draft.cover.slice(0, 500),
      wechatUrl: draft.wechatUrl.slice(0, 500),
      expectedVersion: brainV2WechatDraftVersion(draft.slug, draft),
    });
  }
  return [...bySlug.values()].sort((a, b) =>
    (b.publishedDate ?? b.scheduledDate ?? '').localeCompare(a.publishedDate ?? a.scheduledDate ?? '') || a.slug.localeCompare(b.slug));
}

export function rollingLedgerWindow(now: Date) {
  return { gte: new Date(now.getTime() - 30 * dayMilliseconds), lte: now };
}

export function ledgerSalesWhere(now: Date): Prisma.OrderWhereInput {
  const window = rollingLedgerWindow(now);
  return {
    status: { in: ['confirmed', 'partially_shipped', 'shipped', 'completed'] },
    OR: [{ paidAt: window }, { paidAt: null, createdAt: window }],
  };
}
