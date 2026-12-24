'use client';

import { useState, Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import SiteFooter from '@/components/SiteFooter';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import ProtocolDetailModal from '@/components/ProtocolDetailModal';
import CalculatorsPanel from '@/components/calculators/CalculatorsPanel';
import { isCalculatorType } from '@/components/calculators/CalculatorSelector';
import SpectrumViewer from '@/components/spectra/SpectrumViewer';
import CDMarkerTable from '@/components/support/CDMarkerTable';
import SupportSearchBar from '@/components/support/SupportSearchBar';
import SupportTabs from '@/components/support/SupportTabs';
import SupportCategoryPills from '@/components/support/SupportCategoryPills';
import SupportResourceGrid from '@/components/support/SupportResourceGrid';
import SupportFaqPanel from '@/components/support/SupportFaqPanel';
import { matchesProtocolQuery, protocolSummaries, protocolCategories } from '@/data/protocols-summary';
import { bufferSummaries, bufferCategories, matchesBufferQuery } from '@/data/buffers-summary';
import { getProtocolById } from '@/data/protocols-detail';
import { getBufferById } from '@/data/buffers-detail';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { Protocol } from '@/data/protocols-detail';
import type { BufferDetail } from '@/data/buffers-detail';
import type { ProtocolSummary } from '@/data/protocols-summary';
import type { BufferSummary } from '@/data/buffers-summary';
import { isSupportTab, type SupportTab } from '@/components/support/types';

function SupportContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<SupportTab>('protocols');
  const [selectedCategory, setSelectedCategory] = useState('全部');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [protocolDetails, setProtocolDetails] = useState<Record<string, Protocol>>({});
  const [bufferDetails, setBufferDetails] = useState<Record<string, BufferDetail>>({});
  const [openFaq, setOpenFaq] = useState<string | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const tab = searchParams.get('tab');
    if (isSupportTab(tab)) {
      setActiveTab(tab);
      return;
    }
    setActiveTab('protocols');
  }, [searchParams]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const handleTabChange = (tab: SupportTab) => {
    setActiveTab(tab);
    setSelectedCategory('全部');
    setSearchQuery('');
    setExpandedId(null);
    setOpenFaq(null);

    if (tab === 'protocols') {
      router.replace('/support');
    } else {
      router.replace(`/support?tab=${tab}`);
    }
  };

  const handleCardClick = (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }

    setLoadingId(id);

    if (activeTab === 'protocols') {
      const data = getProtocolById(id);
      if (data) {
        setProtocolDetails((prev) => ({ ...prev, [id]: data }));
      }
    } else {
      const data = getBufferById(id);
      if (data) {
        setBufferDetails((prev) => ({ ...prev, [id]: data }));
      }
    }

    setLoadingId(null);
    setExpandedId(id);
  };

  const handleCloseModal = () => {
    setExpandedId(null);
  };

  const categories =
    activeTab === 'protocols' ? protocolCategories : activeTab === 'buffers' ? bufferCategories : [];
  const calculatorParam = searchParams.get('calculator');
  const initialCalculatorType = isCalculatorType(calculatorParam) ? calculatorParam : undefined;

  const filteredProtocols = protocolSummaries.filter((p) => {
    const matchCategory = selectedCategory === '全部' || p.category === selectedCategory;
    const matchSearch = matchesProtocolQuery(p, searchQuery);
    return matchCategory && matchSearch;
  });

  const filteredBuffers = bufferSummaries.filter((b) => {
    const matchCategory = selectedCategory === '全部' || b.category === selectedCategory;
    const matchSearch = matchesBufferQuery(b, searchQuery);
    return matchCategory && matchSearch;
  });

  const currentItems = activeTab === 'protocols' ? filteredProtocols : filteredBuffers;

  const expandedItem = currentItems.find((item) => item.id === expandedId);
  const isProtocol = activeTab === 'protocols';
  const detailData = expandedItem
    ? isProtocol
      ? protocolDetails[expandedItem.id] || null
      : bufferDetails[expandedItem.id] || null
    : null;

  const showCategoryPills =
    activeTab !== 'calculators' && activeTab !== 'faqs' && activeTab !== 'spectra' && activeTab !== 'cd-markers';

  return (
    <>
      <AdaptiveHeader showNav={true} />

      <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
        <main className="mx-auto max-w-6xl px-4 pb-10 sm:px-6">
          <Breadcrumb items={[
            { label: '首页', href: '/' },
            { label: '实验与支持' },
          ]} />

          <header className="mb-5 border-b border-[var(--brand-color-border)] pb-4 pt-1">
            <h1 className={`libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] ${uiSurfaces.titleText}`}>
              实验与支持
            </h1>
            <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
              Protocol、缓冲液、计算器与常见问题。
            </p>
          </header>

          <SupportTabs
            activeTab={activeTab}
            onTabChange={handleTabChange}
          />

          <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {showCategoryPills ? (
              <SupportCategoryPills
                activeTab={activeTab}
                categories={categories}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
              />
            ) : (
              <div className="hidden lg:block" />
            )}
            <SupportSearchBar
              activeTab={activeTab}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
            />
          </div>

          {activeTab === 'faqs' ? (
            <SupportFaqPanel
              searchQuery={searchQuery}
              openFaq={openFaq}
              onToggleFaq={setOpenFaq}
            />
          ) : activeTab === 'calculators' ? (
            <CalculatorsPanel key={initialCalculatorType ?? 'default'} initialType={initialCalculatorType} />
          ) : activeTab === 'spectra' ? (
            <SpectrumViewer />
          ) : activeTab === 'cd-markers' ? (
            <CDMarkerTable searchQuery={searchQuery} />
          ) : (
            <SupportResourceGrid
              activeTab={activeTab}
              items={currentItems as Array<ProtocolSummary | BufferSummary>}
              searchQuery={searchQuery}
              selectedCategory={selectedCategory}
              onCardClick={handleCardClick}
            />
          )}
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />

      {expandedItem ? (
        <ProtocolDetailModal
          item={expandedItem}
          isProtocol={isProtocol}
          detailData={detailData}
          isLoading={loadingId === expandedItem.id}
          onClose={handleCloseModal}
        />
      ) : null}
    </>
  );
}

export default function SupportClient() {
  return (
    <Suspense fallback={<div className={`min-h-screen ${uiSurfaces.servicePage}`} />}>
      <SupportContent />
    </Suspense>
  );
}
