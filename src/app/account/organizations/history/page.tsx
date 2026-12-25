import AdaptiveHeader from '@/components/AdaptiveHeader';
import AccountSidebar from '@/components/account/AccountSidebar';
import MarkNotificationModuleRead from '@/components/account/MarkNotificationModuleRead';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { SessionOrganizationHistoryPanel } from '@/components/account/OrganizationHistoryPanel';
import SiteFooter from '@/components/SiteFooter';
import { uiSurfaces } from '@/lib/ui-surfaces';

type PageProps = {
  searchParams: Promise<{ organizationId?: string; view?: string }>;
};

export default async function OrganizationHistoryPage({ searchParams }: PageProps) {
  const { organizationId = '', view = 'orders' } = await searchParams;
  const selectedView = view === 'payables' || view === 'receivables' ? 'payables' : view === 'inquiries' ? 'inquiries' : 'orders';
  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <MarkNotificationModuleRead module="organizations" />
      <AdaptiveHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 sm:px-6 lg:pb-12">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '我的账户', href: '/account' }, { label: '组织管理', href: '/account/organizations' }, { label: '组织历史记录' }]} />
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <AccountSidebar activeKey="organizations" />
          <div className="min-w-0 flex-1">
            <header className="mb-5 border-b border-[var(--brand-color-border)] pb-4 pt-1">
              <h1 className={`libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] ${uiSurfaces.titleText}`}>组织历史记录</h1>
              <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>查看所属组织的采购订单、询价记录与应付款状态。</p>
            </header>
            <SessionOrganizationHistoryPanel key={`${organizationId}-${selectedView}`} organizationId={organizationId} view={selectedView} />
          </div>
        </div>
      </main>
      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
