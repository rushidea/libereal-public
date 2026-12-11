import { financeAttention } from '@/lib/finance-workspace';
import { prisma } from '@/lib/prisma';
import { promotionStatusCounts } from '@/lib/promotion-repository';
import { readSiteAnalytics } from '@/lib/site-analytics';
import { agingKeys, type BrainOverview } from './brain-contract';
import { allowedValue } from './brain-projection';

export async function readBrainOverview(now = new Date()): Promise<BrainOverview> {
  const [site, attention, promotions] = await prisma.$transaction(db => Promise.all([
    readSiteAnalytics({ hasFinance: true, hasInquiries: true, hasOrders: true, hasCustomers: true,
      hasContent: false, hasOrganizations: false, hasAudit: false }, now, db),
    financeAttention(db, now), promotionStatusCounts(db, now),
  ]), { timeout: 15_000 });
  const { todo, kpi, insights, receivable } = site;
  if (todo.inquiries === undefined || todo.overdueInquiries === undefined || todo.orders === undefined || todo.overdueOrders === undefined
    || kpi.revenueToday === undefined || kpi.newCustomersMonth === undefined || !insights.revenue30d || !insights.inquiryFunnel
    || !insights.receivableAging || !receivable) throw new Error('Site analytics incomplete');
  const funnel = insights.inquiryFunnel;
  const aging = insights.receivableAging.map(row => {
    const key = allowedValue(agingKeys, row.key);
    if (key === 'unknown') throw new Error('Invalid aging category');
    return { key, amount: row.amount, count: row.count };
  });
  let supplierDifferences = 0, invoiceFollowups = 0;
  for (const entry of attention.values()) {
    supplierDifferences += entry.supplierDifferences;
    invoiceFollowups += entry.invoiceFollowups;
  }
  return {
    analytics: { currency: 'CNY', pendingInquiries: todo.inquiries, overdueInquiries: todo.overdueInquiries,
      pendingOrders: todo.orders, overdueOrders: todo.overdueOrders, newCustomersMonth: kpi.newCustomersMonth,
      revenueToday: kpi.revenueToday, revenue30d: insights.revenue30d.map(row => ({ date: row.date, amount: row.revenue })),
      inquiryCounts: { inquiries: funnel.inquiries, quoted: funnel.quoted, ordered: funnel.ordered } },
    finance: { currency: 'CNY', receivableAmount: receivable.totalAmount, receivableCount: receivable.count,
      receivableOverdueCount: receivable.overdueCount, aging, attentionOrders: attention.size, supplierDifferences, invoiceFollowups },
    promotions,
  };
}
