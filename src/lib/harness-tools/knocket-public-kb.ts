import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { experimentFaqCategories } from '@/data/experiment-faqs';
import { helpFaqs } from '@/data/help-faqs';
import { LEGAL_DOCUMENT_SEEDS } from '@/data/legal-documents';
import { ORDER_PAYMENT_METHODS } from '@/data/payment-methods';
import { SERVICE_EMAILS } from '@/data/serviceEmails';
import { supportFaqs } from '@/data/support-faqs';
import { prisma } from '@/lib/prisma';
import { assertPublicKbContentClean, listPublicKbCustomFaqs } from './brain-v2-wave3-helpers';

export const knocketPublicKbQuerySchema = z.strictObject({
  q: z.string().max(120).trim().optional(),
  category: z.string().max(60).trim().optional(),
  limit: z.number().int().min(1).max(20).default(8),
});

function faqEntries(category: string, entries: { q: string; a: string }[]) {
  return entries.map(({ q, a }) => ({ category, question: q, answer: a }));
}

const publicEntries = [
  ...faqEntries('帮助中心', helpFaqs),
  ...supportFaqs.flatMap(({ category, items }) => faqEntries(category, items)),
  ...experimentFaqCategories.flatMap(({ name, faqs }) => faqEntries(name, faqs)),
  ...ORDER_PAYMENT_METHODS.map(({ label, description }) => ({
    category: '付款方式', question: label, answer: description,
  })),
  { category: '联系邮箱', question: '客服与技术支持', answer: SERVICE_EMAILS.support },
  { category: '联系邮箱', question: '销售咨询与商务合作', answer: SERVICE_EMAILS.sales },
  { category: '联系邮箱', question: '法律事务与隐私请求', answer: SERVICE_EMAILS.legal },
  ...LEGAL_DOCUMENT_SEEDS
    .filter(({ published, showOnLegalPage }) => published && showOnLegalPage)
    .map(({ id, title, sitePath, description }) => ({
      category: '法律文档', question: title, answer: description, id, title, sitePath: sitePath ?? null, description,
    })),
].map(item => ({
  item,
  category: item.category.toLowerCase(),
  question: item.question.toLowerCase(),
  answer: item.answer.toLowerCase(),
}));

const CJK_STOPWORDS = new Set([
  '请问', '你们', '什么', '多少', '怎么', '如何', '可以', '是否', '一下', '哪些',
  '的是', '官网', '这里', '咨询', '我想', '想问', '您好', '你好', '关于', '需要',
]);

function extractFallbackTokens(query: string): string[] {
  const lower = query.toLowerCase();
  const tokens = new Set<string>();
  for (const match of lower.matchAll(/[a-z0-9][a-z0-9._-]{1,}/g)) {
    tokens.add(match[0]);
  }
  for (const match of lower.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    const run = match[0];
    for (let i = 0; i <= run.length - 2; i++) {
      const gram = run.slice(i, i + 2);
      if (!CJK_STOPWORDS.has(gram)) tokens.add(gram);
    }
  }
  return [...tokens];
}

type KbItem = { category: string; question: string; answer: string } & Record<string, unknown>;
type IndexedKbEntry = { item: KbItem; category: string; question: string; answer: string };

function scoreAndFormatEntries(
  entries: IndexedKbEntry[],
  input: z.input<typeof knocketPublicKbQuerySchema>,
) {
  const { q, category, limit } = knocketPublicKbQuerySchema.parse(input);
  const terms = [...new Set(q?.toLowerCase().split(/\s+/).filter(Boolean))];
  const categoryFilter = category?.toLowerCase();
  const scoped = entries.filter(entry => !categoryFilter || entry.category === categoryFilter);
  const scoreTerm = (entry: IndexedKbEntry, term: string) =>
    entry.question.includes(term) ? 3
      : entry.category.includes(term) ? 2
      : entry.answer.includes(term) ? 1 : 0;

  let matches = scoped.flatMap(entry => {
    const scores = terms.map(term => scoreTerm(entry, term));
    if (scores.includes(0)) return [];
    return [{ item: entry.item, score: scores.reduce<number>((total, score) => total + score, 0) }];
  }).sort((a, b) => b.score - a.score);

  if (matches.length === 0 && q && /[\u4e00-\u9fff]/.test(q)) {
    const fallbackTokens = extractFallbackTokens(q);
    if (fallbackTokens.length > 0) {
      matches = scoped.flatMap(entry => {
        const score = fallbackTokens.reduce<number>((total, token) => total + scoreTerm(entry, token), 0);
        return score > 0 ? [{ item: entry.item, score }] : [];
      }).sort((a, b) => b.score - a.score);
    }
  }

  return {
    items: matches.slice(0, limit).map(({ item }) => ({
      ...item, answer: item.answer.slice(0, 800).toWellFormed(),
    })),
    total: matches.length,
  };
}

export function queryPublicCustomerKb(input: z.input<typeof knocketPublicKbQuerySchema>) {
  return scoreAndFormatEntries(publicEntries, input);
}

export async function queryPublicCustomerKbWithCustom(
  input: z.input<typeof knocketPublicKbQuerySchema>,
  db: Pick<Prisma.TransactionClient, 'transientEntry'> = prisma,
) {
  const custom = (await listPublicKbCustomFaqs(db, { includeUnpublished: false })).filter(faq => {
    try {
      assertPublicKbContentClean({ category: faq.category, question: faq.question, answer: faq.answer });
      return true;
    } catch {
      return false;
    }
  });
  const merged: IndexedKbEntry[] = [
    ...custom.map(faq => ({
      item: { category: faq.category, question: faq.question, answer: faq.answer, id: faq.id, source: 'custom_faq' },
      category: faq.category.toLowerCase(),
      question: faq.question.toLowerCase(),
      answer: faq.answer.toLowerCase(),
    })),
    ...publicEntries,
  ];
  return scoreAndFormatEntries(merged, input);
}
