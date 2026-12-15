'use client';

import { EmptyState } from '@/components/ui/EmptyState';
import Link from 'next/link';
import { useState, useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import SiteFooter from '@/components/SiteFooter';
import ProductCard from '@/components/ProductCard';

import QuickOrderModal from '@/components/QuickOrderModal';

import { useCart } from '@/context/CartContext';
import { Product } from '@/types/Product';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import ApplicationScenes from '@/components/home/ApplicationScenes';
import ProductHighlights from '@/components/home/ProductHighlights';
import HomeResourceServices from '@/components/home/HomeResourceServices';
import HomeCampaignHero from '@/components/home/HomeCampaignHero';
import ResearchLifeMosaic from '@/components/home/ResearchLifeMosaic';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { buildProductSearchQuery } from '@/lib/product-search-contract';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import MobileAccountMenu from '@/components/mobile/MobileAccountMenu';
import { productCategories } from '@/data/categories';
import { SITE_DISPLAY_NAME, SITE_HOME_DESCRIPTION } from '@/lib/seo/site-identity';

type SortOption = 'relevance' | 'price-low' | 'price-high' | 'name';

const homeProductGridClass = 'grid grid-cols-1 gap-3 min-[740px]:grid-cols-2 min-[900px]:grid-cols-3 lg:grid-cols-5 sm:gap-5';


export default function HomeClient() {
  const [showQuickOrder, setShowQuickOrder] = useState(false);
  const [results, setResults] = useState<Product[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('relevance');
  const [mobileProductSheet, setMobileProductSheet] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const { addItem, removeItem, isInCart } = useCart();

  const handleSearch = (searchQuery: string) => {
    setHasSearched(true);
    if (!searchQuery.trim()) {
      setResults([]);
      return;
    }
    fetch(`/api/products?${buildProductSearchQuery({ keyword: searchQuery, limit: 50 })}`)
      .then(r => r.json())
      .then(data => {
        setResults(data.products || []);
      })
      .catch(() => setResults([]));
  };

  const filteredResults = useMemo(() => {
    const filtered = [...results];
    if (sortBy === 'price-low') filtered.sort((a, b) => (a.price || 0) - (b.price || 0));
    else if (sortBy === 'price-high') filtered.sort((a, b) => (b.price || 0) - (a.price || 0));
    else if (sortBy === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name));
    return filtered;
  }, [results, sortBy]);

  return (
    <>
      <AdaptiveHeader
        showNav
        onSearch={handleSearch}
        showQuickOrder
        onQuickOrderToggle={() => setShowQuickOrder(true)}
      />

      {showQuickOrder && <QuickOrderModal onClose={() => setShowQuickOrder(false)} />}

      <div className={`min-h-screen ${uiSurfaces.servicePage} pb-16 lg:pb-0`}>
      <div className="relative z-0">
        <h1 className="sr-only text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">{SITE_DISPLAY_NAME}</h1>
        <p className="sr-only">{SITE_HOME_DESCRIPTION}</p>
        {!hasSearched ? (
        <>
          <div className="px-4 sm:px-6">
            <div className="mx-auto max-w-6xl">
              <ResearchLifeMosaic parallax />
            </div>
          </div>
          <HomeCampaignHero />

          <ApplicationScenes />

          <HomeResourceServices />

          <ProductHighlights />
        </>
      ) : (
        <main className="flex-1 py-4 sm:py-6 px-4">
          <div className="max-w-6xl mx-auto">
            <div className={`${uiSurfaces.panel} mb-4 p-3 text-center sm:p-4`}>
              <h2 className="text-[var(--brand-color-text)] mb-1 text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">
                {hasSearched ? '搜索结果' : '所有产品'}
              </h2>
              <label className="flex flex-wrap items-center justify-center gap-2">
                <span className="text-[length:var(--type-body)] text-[var(--brand-color-text-tertiary)]">排序:</span>
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortOption)} className={`${uiSurfaces.input} ${uiSurfaces.focusRing} min-h-[44px] p-2 text-[length:var(--type-body)]`}>
                  <option value="relevance">相关性</option>
                  <option value="price-low">价格从低到高</option>
                  <option value="price-high">价格从高到低</option>
                  <option value="name">名称 A-Z</option>
                </select>
              </label>
            </div>
            {filteredResults.length === 0 ? (
              <EmptyState
                title="未找到产品"
                body="试试输入抗体名称、货号或靶点，或调整筛选条件"
                icon={<Sparkles size={20} />}
                className={uiSurfaces.panel}
                primaryAction={{ label: '清除搜索', onClick: () => {
                  setHasSearched(false);
                  setResults([]);
                } }}
              />
            ) : (
              <div className={homeProductGridClass}>
                {filteredResults.map((product) => (
                  <ProductCard key={product.id} product={product} onAddToCart={addItem} onRemoveFromCart={removeItem} isInCart={isInCart(product.id)} />
                ))}
              </div>
            )}
          </div>
        </main>
      )}
      </div>
      </div>

      <MobileBottomNav />

      <MobileAccountMenu
        isOpen={showAccountMenu}
        onClose={() => setShowAccountMenu(false)}
      />

      {mobileProductSheet && (
        <>
          <div className="fixed inset-0 z-site-overlay bg-black/40" onClick={() => setMobileProductSheet(false)} />
          <div className="fixed bottom-0 left-0 right-0 z-site-overlay max-h-[80vh] overflow-y-auto rounded-t-[var(--brand-border-radius)] bg-[var(--brand-color-bg-modal)] pb-8 safe-area-inset-bottom">
            <div className="w-12 h-1 bg-[var(--brand-color-bg-active)] rounded-full mx-auto mt-3 mb-4" />
            <div className="px-4 pb-2">
              <h3 className="text-[var(--brand-color-text)] mb-4 text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">产品分类</h3>
              <div className="grid grid-cols-2 gap-2">
                {productCategories.map((cat) => (
                  <Link key={cat.name} href={`/products?cat=${encodeURIComponent(cat.name)}`} onClick={() => setMobileProductSheet(false)} className={`${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} flex min-h-[44px] items-center justify-center text-center`}>
                    {cat.name}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      <SiteFooter />
    </>
  );
}
