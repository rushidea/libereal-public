import { z } from 'zod';
import { experimentFaqCategories } from '@/data/experiment-faqs';
import { helpFaqs } from '@/data/help-faqs';
import { LEGAL_DOCUMENT_SEEDS } from '@/data/legal-documents';
import { ORDER_PAYMENT_METHODS } from '@/data/payment-methods';
import { SERVICE_EMAILS } from '@/data/serviceEmails';
import { supportFaqs } from '@/data/support-faqs';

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

export function queryPublicCustomerKb(input: z.input<typeof knocketPublicKbQuerySchema>) {
  const { q, category, limit } = knocketPublicKbQuerySchema.parse(input);
  const terms = [...new Set(q?.toLowerCase().split(/\s+/).filter(Boolean))];
  const categoryFilter = category?.toLowerCase();
  const matches = publicEntries.flatMap(entry => {
    if (categoryFilter && entry.category !== categoryFilter) return [];
    const scores = terms.map(term => {
      if (entry.question.includes(term)) return 3;
      if (entry.category.includes(term)) return 2;
      return entry.answer.includes(term) ? 1 : 0;
    });
    if (scores.includes(0)) return [];
    return [{ item: entry.item, score: scores.reduce<number>((total, score) => total + score, 0) }];
  }).sort((a, b) => b.score - a.score);

  return {
    items: matches.slice(0, limit).map(({ item }) => ({
      ...item, answer: item.answer.slice(0, 800).toWellFormed(),
    })),
    total: matches.length,
  };
}
