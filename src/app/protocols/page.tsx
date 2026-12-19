'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, ChevronLeft, ChevronRight, Search, SlidersHorizontal, Users, X } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import BufferCard from '@/components/BufferCard';
import ProtocolCard from '@/components/ProtocolCard';
import SiteFooter from '@/components/SiteFooter';
import CalculatorsPanel from '@/components/calculators/CalculatorsPanel';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import {
  ProtocolListCategoryBanner,
  getProtocolCategoryArtworkSrc,
  getProtocolCategoryDescription,
  getProtocolDisciplineArtworkSrc,
} from '@/components/protocols/ProtocolCategoryArtwork';
import ProtocolsMobileFilterSheet from '@/components/protocols/ProtocolsMobileFilterSheet';
import SpectrumViewer from '@/components/spectra/SpectrumViewer';
import { EmptyState } from '@/components/ui/EmptyState';
import type { ProtocolContent, RecipeContent, UserRecipe } from '@/components/community/types';
import { bufferCategories, bufferSummaries, matchesBufferQuery } from '@/data/buffers-summary';
import {
  PROTOCOL_DISCIPLINE_GROUPS,
  getDisciplineGroupForCategory,
  type ProtocolDisciplineGroupId,
} from '@/data/protocol-taxonomy';
import {
  matchesProtocolQuery,
  protocolCategories,
  protocolSummaries,
  type ProtocolSummary,
} from '@/data/protocols-summary';
import { uiSurfaces } from '@/lib/ui-surfaces';

type TabType = 'protocols' | 'buffers' | 'calculators' | 'community' | 'spectra';
type DifficultyFilter = '全部难度' | ProtocolSummary['difficulty'];
type GroupFilter = 'all' | ProtocolDisciplineGroupId;

const VALID_TABS: readonly TabType[] = ['protocols', 'buffers', 'calculators', 'community', 'spectra'];
const DIFFICULTY_OPTIONS: readonly DifficultyFilter[] = ['全部难度', '基础', '中级', '高级'];
const PAGE_SIZE = 18;

const TAB_ITEMS: readonly { id: TabType; label: string }[] = [
  { id: 'protocols', label: '实验方案' },
  { id: 'buffers', label: '缓冲液配制' },
  { id: 'calculators', label: '计算工具' },
  { id: 'community', label: '用户贡献' },
  { id: 'spectra', label: '荧光光谱' },
];

const PROTOCOL_KEYWORDS = [
  '细胞培养',
  '支原体',
  'Seahorse',
  'SPR',
  '类器官',
  '斑马鱼',
  'LNP',
  'PROTAC',
] as const;

const BUFFER_KEYWORDS = [
  'HBSS',
  'PBS',
  'DPBS',
  'TBST',
  'HBS-EP+',
  '柠檬酸盐',
  'E3',
  'CTAB',
] as const;

const COMMUNITY_KEYWORDS = ['神经元', '磷酸化', 'Western'] as const;

const DIFFICULTY_DOT_CLASS: Record<ProtocolSummary['difficulty'], string> = {
  基础: 'bg-[var(--brand-color-success)]',
  中级: 'bg-[var(--brand-color-warning)]',
  高级: 'bg-[var(--brand-color-error)]',
};

function isTabType(value: string | null): value is TabType {
  return value !== null && (VALID_TABS as readonly string[]).includes(value);
}

function isDifficultyFilter(value: string | null): value is DifficultyFilter {
  return value !== null && (DIFFICULTY_OPTIONS as readonly string[]).includes(value);
}

const LEGACY_GROUP_ALIASES: Readonly<Record<string, ProtocolDisciplineGroupId>> = {
  molecular: 'molecular-viral',
  'cell-imaging': 'cell-organoid',
  'single-cell-flow': 'singlecell-metab',
};

function resolveGroupFilter(value: string | null): ProtocolDisciplineGroupId | undefined {
  if (!value) return undefined;
  if (PROTOCOL_DISCIPLINE_GROUPS.some((group) => group.id === value)) {
    return value as ProtocolDisciplineGroupId;
  }
  return LEGACY_GROUP_ALIASES[value];
}

function buildProtocolsQuery(params: {
  tab: TabType;
  group?: GroupFilter;
  category: string;
  difficulty: DifficultyFilter;
  q: string;
  page?: number;
}): string {
  const sp = new URLSearchParams();
  if (params.tab !== 'protocols') sp.set('tab', params.tab);
  if (params.tab === 'protocols' && params.group && params.group !== 'all') {
    sp.set('group', params.group);
  }
  if (params.category && params.category !== '全部') sp.set('category', params.category);
  if (params.tab === 'protocols' && params.difficulty !== '全部难度') {
    sp.set('difficulty', params.difficulty);
  }
  const trimmedQ = params.q.trim();
  if (trimmedQ) sp.set('q', trimmedQ);
  if (params.page && params.page > 1) sp.set('page', String(params.page));
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

function PaginationBar({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalPages <= 1) return null;

  return (
    <nav
      aria-label="列表分页"
      className="mt-8 flex items-center justify-center gap-3 border-t border-[var(--brand-color-hairline)] pt-6"
    >
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius)] border px-3.5 text-[length:var(--type-button)] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[38px] ${uiSurfaces.panel} ${uiSurfaces.text} hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing}`}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        <span>上一页</span>
      </button>

      <span
        className={`min-w-[4.5rem] text-center font-mono text-[length:var(--type-meta)] font-medium tabular-nums ${uiSurfaces.textSecondary}`}
      >
        {page} / {totalPages}
      </span>

      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius)] border px-3.5 text-[length:var(--type-button)] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[38px] ${uiSurfaces.panel} ${uiSurfaces.text} hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing}`}
      >
        <span>下一页</span>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  );
}

const protocolSummaryById = new Map<string, ProtocolSummary>(
  protocolSummaries.map((item) => [item.id, item]),
);

function ProtocolsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const tabParam = searchParams.get('tab');
  const activeTab: TabType = isTabType(tabParam) ? tabParam : 'protocols';

  const categories =
    activeTab === 'protocols'
      ? protocolCategories
      : activeTab === 'buffers'
        ? bufferCategories
        : [];

  const rawCategory = searchParams.get('category');
  const selectedCategory =
    rawCategory && categories.some((c) => c.name === rawCategory) ? rawCategory : '全部';

  const rawGroup = searchParams.get('group');
  const resolvedRawGroup = resolveGroupFilter(rawGroup);
  const derivedGroupFromCategory =
    activeTab === 'protocols' && selectedCategory !== '全部'
      ? getDisciplineGroupForCategory(selectedCategory)?.id
      : undefined;

  const selectedGroup: GroupFilter =
    activeTab === 'protocols'
      ? resolvedRawGroup ?? derivedGroupFromCategory ?? 'all'
      : 'all';

  const activeDisciplineGroup =
    selectedGroup !== 'all'
      ? PROTOCOL_DISCIPLINE_GROUPS.find((g) => g.id === selectedGroup)
      : undefined;

  const rawDifficulty = searchParams.get('difficulty');
  const selectedDifficulty: DifficultyFilter =
    activeTab === 'protocols' && isDifficultyFilter(rawDifficulty) ? rawDifficulty : '全部难度';

  const rawPage = Number(searchParams.get('page') ?? '1');
  const currentPageParam = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  const urlQuery = searchParams.get('q') ?? '';
  const [searchQuery, setSearchQuery] = useState(urlQuery);
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const [communityRecipes, setCommunityRecipes] = useState<UserRecipe[]>([]);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communitySubType, setCommunitySubType] = useState<'all' | 'protocol' | 'buffer'>('all');

  useEffect(() => {
    if (activeTab === 'community' && communityRecipes.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCommunityLoading(true);
      fetch('/api/user/recipes/public')
        .then((r) => r.json())
        .then((data) => {
          setCommunityRecipes(data.recipes || []);
          setCommunityLoading(false);
        })
        .catch(() => {
          setCommunityLoading(false);
        });
    }
  }, [activeTab, communityRecipes.length]);

  const updateRouteParams = (next: {
    tab?: TabType;
    group?: GroupFilter;
    category?: string;
    difficulty?: DifficultyFilter;
    q?: string;
    page?: number;
  }) => {
    const query = buildProtocolsQuery({
      tab: next.tab ?? activeTab,
      group: next.group ?? selectedGroup,
      category: next.category ?? selectedCategory,
      difficulty: next.difficulty ?? selectedDifficulty,
      q: next.q ?? searchQuery,
      page: next.page ?? 1,
    });
    router.replace(`/protocols${query}`, { scroll: false });
  };

  const handleTabChange = (tab: TabType) => {
    setSearchQuery('');
    setMobileFilterOpen(false);
    updateRouteParams({
      tab,
      group: 'all',
      category: '全部',
      difficulty: '全部难度',
      q: '',
      page: 1,
    });
  };

  const handleGroupChange = (group: GroupFilter, scrollTop = false) => {
    updateRouteParams({
      group,
      category: '全部',
      page: 1,
    });
    if (scrollTop && typeof window !== 'undefined') {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    }
  };

  const handleCategoryChange = (category: string) => {
    if (activeTab === 'protocols') {
      const ownerGroup =
        category === '全部'
          ? selectedGroup
          : getDisciplineGroupForCategory(category)?.id ?? selectedGroup;
      updateRouteParams({
        group: ownerGroup,
        category,
        page: 1,
      });
      return;
    }
    updateRouteParams({ category, page: 1 });
  };

  const handleDifficultyChange = (difficulty: DifficultyFilter) => {
    updateRouteParams({ difficulty, page: 1 });
  };

  const handleKeywordClick = (keyword: string) => {
    const nextQ = searchQuery.trim().toLowerCase() === keyword.toLowerCase() ? '' : keyword;
    setSearchQuery(nextQ);
    updateRouteParams({ q: nextQ, page: 1 });
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    updateRouteParams({ q: '', page: 1 });
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    updateRouteParams({
      group: 'all',
      category: '全部',
      difficulty: '全部难度',
      q: '',
      page: 1,
    });
  };

  const handlePageChange = (nextPage: number) => {
    updateRouteParams({ page: nextPage });
    if (typeof window !== 'undefined') {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredProtocols = protocolSummaries.filter((p) => {
    const matchGroup =
      selectedGroup === 'all' ||
      (activeDisciplineGroup?.categories as readonly string[] | undefined)?.includes(p.category);
    const matchCategory = selectedCategory === '全部' || p.category === selectedCategory;
    const matchDifficulty =
      selectedDifficulty === '全部难度' || p.difficulty === selectedDifficulty;
    const matchSearch = matchesProtocolQuery(p, searchQuery);
    return Boolean(matchGroup) && matchCategory && matchDifficulty && matchSearch;
  });

  const filteredBuffers = bufferSummaries.filter((b) => {
    const matchCategory = selectedCategory === '全部' || b.category === selectedCategory;
    const matchSearch = matchesBufferQuery(b, searchQuery);
    return matchCategory && matchSearch;
  });

  const filteredCommunity = communityRecipes
    .filter((r) => communitySubType === 'all' || r.type === communitySubType)
    .filter((r) => {
      if (!normalizedQuery) return true;
      return (
        r.name.toLowerCase().includes(normalizedQuery) ||
        (r.description || '').toLowerCase().includes(normalizedQuery) ||
        (r.content?.category || '').toLowerCase().includes(normalizedQuery)
      );
    });

  const isCuratedProtocolsView =
    activeTab === 'protocols' &&
    selectedGroup === 'all' &&
    selectedCategory === '全部' &&
    selectedDifficulty === '全部难度' &&
    !normalizedQuery;

  const protocolTotalPages = Math.max(1, Math.ceil(filteredProtocols.length / PAGE_SIZE));
  const safeProtocolPage = Math.min(currentPageParam, protocolTotalPages);
  const paginatedProtocols = filteredProtocols.slice(
    (safeProtocolPage - 1) * PAGE_SIZE,
    safeProtocolPage * PAGE_SIZE,
  );

  const bufferTotalPages = Math.max(1, Math.ceil(filteredBuffers.length / PAGE_SIZE));
  const safeBufferPage = Math.min(currentPageParam, bufferTotalPages);
  const paginatedBuffers = filteredBuffers.slice(
    (safeBufferPage - 1) * PAGE_SIZE,
    safeBufferPage * PAGE_SIZE,
  );

  const returnQuery = buildProtocolsQuery({
    tab: activeTab,
    group: selectedGroup,
    category: selectedCategory,
    difficulty: selectedDifficulty,
    q: searchQuery,
    page: activeTab === 'protocols' ? safeProtocolPage : safeBufferPage,
  });

  const showSearchBar =
    activeTab === 'protocols' || activeTab === 'buffers' || activeTab === 'community';

  const keywords =
    activeTab === 'protocols'
      ? PROTOCOL_KEYWORDS
      : activeTab === 'buffers'
        ? BUFFER_KEYWORDS
        : COMMUNITY_KEYWORDS;

  const searchPlaceholder =
    activeTab === 'protocols'
      ? '搜索实验方案或简称（如 支原体、类器官、SPR、AAV）…'
      : activeTab === 'buffers'
        ? '搜索缓冲液或缩写（如 HBSS、TBST、HBS-EP+、E3）…'
        : '搜索用户分享的实验方案或配方…';

  const hasActiveFilter =
    Boolean(normalizedQuery) ||
    selectedGroup !== 'all' ||
    selectedCategory !== '全部' ||
    (activeTab === 'protocols' && selectedDifficulty !== '全部难度');

  const hasMobileSheetFilter =
    selectedCategory !== '全部' ||
    (activeTab === 'protocols' && selectedDifficulty !== '全部难度');

  const mobileSheetSubcategories =
    activeTab === 'buffers'
      ? bufferCategories.map((c) => c.name)
      : activeDisciplineGroup
        ? ['全部', ...activeDisciplineGroup.categories]
        : protocolCategories.map((c) => c.name);

  const showMobileFilterButton = activeTab === 'protocols' || activeTab === 'buffers';

  return (
    <>
      <AdaptiveHeader showNav={true} />

      <div className={`min-h-screen overflow-x-clip pb-20 lg:pb-8 ${uiSurfaces.servicePage}`}>
        <main className="mx-auto max-w-6xl px-4 py-4 sm:px-6 sm:py-8">
          <Breadcrumb
            items={[
              { label: '首页', href: '/' },
              { label: '实验方案库' },
            ]}
          />

          <header className="mb-3 sm:mb-5">
            <h1
              className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
            >
              实验方案库
            </h1>
          </header>

          {/* Primary 5 tabs: single-row horizontal scrollable underline strip on mobile (<640px), full underline bar on desktop */}
          <div
            role="tablist"
            aria-label="实验方案库板块"
            className="mb-3.5 flex items-center gap-1 overflow-x-auto border-b border-[var(--brand-color-hairline)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mb-5 sm:gap-2"
          >
            {TAB_ITEMS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleTabChange(tab.id)}
                  className={`-mb-px inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center whitespace-nowrap border-b-2 px-3 text-[length:var(--type-button)] font-medium transition-colors sm:px-4 ${uiSurfaces.focusRing} ${
                    isActive
                      ? 'border-[var(--brand-color-primary)] text-[var(--brand-color-text-interactive)]'
                      : `border-transparent ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text)]`
                  }`}
                >
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Compact Search + Mobile Filter Trigger Row (keeps mobile top chrome slim so cards stay above the fold) */}
          {showSearchBar ? (
            <section
              aria-label="检索与常用实验关键词"
              className="mb-3 sm:mb-5"
            >
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search
                    size={17}
                    aria-hidden="true"
                    className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 ${uiSurfaces.textInteractive}`}
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => {
                      window.setTimeout(() => setSearchFocused(false), 160);
                    }}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSearchQuery(next);
                      updateRouteParams({ q: next, page: 1 });
                    }}
                    placeholder={searchPlaceholder}
                    aria-label={searchPlaceholder}
                    className={`min-h-[44px] w-full py-2 pl-10 pr-10 text-[length:var(--type-body)] ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      aria-label="清空搜索内容"
                      className={`absolute right-1 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-[var(--brand-border-radius-sm)] ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {showMobileFilterButton ? (
                  <div className="shrink-0 sm:hidden">
                    <button
                      type="button"
                      onClick={() => setMobileFilterOpen(true)}
                      aria-haspopup="dialog"
                      aria-expanded={mobileFilterOpen}
                      className={`relative inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius)] border px-3 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                        hasMobileSheetFilter
                          ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-active)] text-[var(--brand-color-text-interactive)]'
                          : `${uiSurfaces.panel} ${uiSurfaces.text}`
                      }`}
                    >
                      <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>筛选</span>
                      {hasMobileSheetFilter ? (
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-primary)]"
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Quick keywords: revealed on mobile only when search is focused or active, always visible on sm+ */}
              <div
                className={`${
                  searchFocused || Boolean(normalizedQuery) ? 'flex' : 'hidden sm:flex'
                } mt-2.5 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:gap-2`}
              >
                <span className={`shrink-0 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                  常用检索：
                </span>
                {keywords.map((kw) => {
                  const isKwActive = normalizedQuery === kw.toLowerCase();
                  return (
                    <button
                      key={kw}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleKeywordClick(kw)}
                      className={`inline-flex min-h-[36px] shrink-0 cursor-pointer items-center rounded-[var(--brand-border-radius-pill)] border px-3 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                        isKwActive
                          ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-active)] text-[var(--brand-color-text-interactive)]'
                          : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-primary-border-hover)] hover:text-[var(--brand-color-text)]'
                      }`}
                    >
                      {kw}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Protocols 2-tier cascading discipline filter */}
          {activeTab === 'protocols' ? (
            <div className="mb-4 space-y-2.5 sm:mb-6 sm:space-y-3">
              {/* Row 1: Single-row horizontal scroll on mobile, discipline pills + difficulty bar on desktop */}
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                <div
                  aria-label="按实验学科大类筛选"
                  className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:gap-2"
                >
                  <button
                    type="button"
                    aria-pressed={selectedGroup === 'all' && selectedCategory === '全部'}
                    onClick={() => handleGroupChange('all')}
                    className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center rounded-[var(--brand-border-radius-pill)] border px-3.5 text-[length:var(--type-meta)] font-medium transition-colors sm:min-h-[38px] ${uiSurfaces.focusRing} ${
                      selectedGroup === 'all' && selectedCategory === '全部'
                        ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                        : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-primary-border-hover)] hover:text-[var(--brand-color-text)]`
                    }`}
                  >
                    全部
                  </button>

                  {PROTOCOL_DISCIPLINE_GROUPS.map((group) => {
                    const isActive = selectedGroup === group.id;
                    return (
                      <button
                        key={group.id}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => handleGroupChange(isActive ? 'all' : group.id)}
                        className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center rounded-[var(--brand-border-radius-pill)] border px-3.5 text-[length:var(--type-meta)] font-medium transition-colors sm:min-h-[38px] ${uiSurfaces.focusRing} ${
                          isActive
                            ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                            : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-primary-border-hover)] hover:text-[var(--brand-color-text)]`
                        }`}
                      >
                        {group.label}
                      </button>
                    );
                  })}
                </div>

                {/* Desktop Difficulty & Reset controls (moved into bottom sheet on <640px) */}
                <div className="hidden items-center justify-between gap-3 sm:flex">
                  <div
                    role="group"
                    aria-label="按实验难度筛选"
                    className={`inline-flex items-center gap-1 rounded-[var(--brand-border-radius)] p-1 ${uiSurfaces.panel}`}
                  >
                    {DIFFICULTY_OPTIONS.map((diff) => {
                      const isActive = selectedDifficulty === diff;
                      return (
                        <button
                          key={diff}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => handleDifficultyChange(diff)}
                          className={`inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-[var(--brand-border-radius-sm)] px-2.5 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                            isActive
                              ? 'bg-[var(--brand-color-bg-active)] text-[var(--brand-color-text-interactive)]'
                              : `${uiSurfaces.textSecondary} hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)]`
                          }`}
                        >
                          {diff !== '全部难度' ? (
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${DIFFICULTY_DOT_CLASS[diff]}`}
                              aria-hidden="true"
                            />
                          ) : null}
                          <span>{diff}</span>
                        </button>
                      );
                    })}
                  </div>

                  {hasActiveFilter ? (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className={`min-h-[36px] cursor-pointer px-1 text-[length:var(--type-meta)] underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                    >
                      重置筛选
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Row 2 (Desktop only): Subcategory pills shown ONLY when a discipline group is selected */}
              {activeDisciplineGroup ? (
                <div
                  aria-label="细分方向筛选"
                  className="hidden flex-wrap items-center gap-2 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 sm:flex"
                >
                  <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                    细分方向：
                  </span>
                  {(['全部', ...activeDisciplineGroup.categories] as const).map((subName) => {
                    const isSubActive = selectedCategory === subName;
                    return (
                      <button
                        key={subName}
                        type="button"
                        aria-pressed={isSubActive}
                        onClick={() => handleCategoryChange(subName)}
                        className={`inline-flex min-h-[34px] cursor-pointer items-center rounded-[var(--brand-border-radius-pill)] border px-3 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                          isSubActive
                            ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-interactive)]'
                            : `border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-primary-border-hover)] hover:text-[var(--brand-color-text)]`
                        }`}
                      >
                        {subName}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {/* Mobile compact active secondary filter chips (<640px) */}
              {hasMobileSheetFilter ? (
                <div className="flex flex-wrap items-center gap-1.5 sm:hidden">
                  {selectedCategory !== '全部' ? (
                    <button
                      type="button"
                      onClick={() => handleCategoryChange('全部')}
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-[var(--brand-border-radius-pill)] border border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-active)] px-2.5 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
                    >
                      <span>{selectedCategory}</span>
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                  {selectedDifficulty !== '全部难度' ? (
                    <button
                      type="button"
                      onClick={() => handleDifficultyChange('全部难度')}
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-[var(--brand-border-radius-pill)] border border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-active)] px-2.5 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
                    >
                      <span>难度：{selectedDifficulty}</span>
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className={`min-h-[36px] px-1.5 text-[length:var(--type-meta)] underline ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
                  >
                    重置
                  </button>
                </div>
              ) : null}
            </div>
          ) : activeTab === 'buffers' ? (
            <div className="mb-4 flex items-center justify-between gap-3 sm:mb-6">
              <div
                aria-label="按缓冲液适用方向筛选"
                className="-mx-1 flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:gap-2"
              >
                {bufferCategories.map((cat) => {
                  const isActive = selectedCategory === cat.name;
                  return (
                    <button
                      key={cat.name}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleCategoryChange(cat.name)}
                      className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center rounded-[var(--brand-border-radius-pill)] border px-3.5 text-[length:var(--type-meta)] font-medium transition-colors sm:min-h-[38px] ${uiSurfaces.focusRing} ${
                        isActive
                          ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                          : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-primary-border-hover)] hover:text-[var(--brand-color-text)]`
                      }`}
                    >
                      <span>{cat.name}</span>
                    </button>
                  );
                })}
              </div>

              {hasActiveFilter ? (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className={`hidden shrink-0 cursor-pointer px-1 text-[length:var(--type-meta)] underline sm:inline-flex sm:min-h-[36px] sm:items-center ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                >
                  重置筛选
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Mobile Bottom Filter Sheet */}
          <ProtocolsMobileFilterSheet
            open={mobileFilterOpen}
            onClose={() => setMobileFilterOpen(false)}
            groupLabel={
              activeTab === 'buffers'
                ? '缓冲液方向'
                : activeDisciplineGroup?.label ?? '全部学科方向'
            }
            subcategories={mobileSheetSubcategories}
            selectedCategory={selectedCategory}
            onSelectCategory={(cat) => handleCategoryChange(cat)}
            showDifficulty={activeTab === 'protocols'}
            difficulties={DIFFICULTY_OPTIONS}
            selectedDifficulty={selectedDifficulty}
            onSelectDifficulty={(diff) => handleDifficultyChange(diff)}
            onReset={() => {
              handleResetFilters();
              setMobileFilterOpen(false);
            }}
          />

          {/* Main Tab Content */}
          {activeTab === 'calculators' ? (
            <CalculatorsPanel />
          ) : activeTab === 'spectra' ? (
            <SpectrumViewer />
          ) : activeTab === 'community' ? (
            <div>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  {(['all', 'protocol', 'buffer'] as const).map((t) => {
                    const labels = {
                      all: '全部贡献',
                      protocol: '实验方案',
                      buffer: '缓冲液/配方',
                    };
                    const isActive = communitySubType === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => setCommunitySubType(t)}
                        className={`min-h-[44px] rounded-[var(--brand-border-radius-pill)] border px-3.5 text-[length:var(--type-meta)] font-medium transition-colors sm:min-h-[38px] ${uiSurfaces.focusRing} ${
                          isActive
                            ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                            : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-primary-border-hover)]`
                        }`}
                      >
                        {labels[t]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {communityLoading ? (
                <div
                  role="status"
                  aria-label="正在加载用户贡献"
                  className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
                >
                  {[0, 1, 2].map((i) => (
                    <div key={i} className={`rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.panel}`}>
                      <div className={`${uiSurfaces.skeleton} mb-3 h-4 w-20`} />
                      <div className={`${uiSurfaces.skeleton} mb-2 h-5 w-4/5`} />
                      <div className={`${uiSurfaces.skeleton} mb-4 h-4 w-full`} />
                      <div className={`${uiSurfaces.skeleton} h-4 w-1/2`} />
                    </div>
                  ))}
                </div>
              ) : filteredCommunity.length === 0 ? (
                <EmptyState
                  className={uiSurfaces.panel}
                  icon={<Users className="size-5" />}
                  title={normalizedQuery ? '未找到匹配的用户贡献内容' : '暂无用户贡献内容'}
                  body={
                    normalizedQuery
                      ? '尝试更换其他关键词，或清空搜索查看所有公开分享。'
                      : '登录后可在个人中心的「我的实验方案 / 我的配方」中整理并公开分享实验室验证过的实用流程与技巧。'
                  }
                  primaryAction={normalizedQuery ? { label: '清空搜索', onClick: handleClearSearch } : undefined}
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredCommunity.map((recipe) => {
                    const content = recipe.content;
                    const displayName = '匿名科研用户';
                    const link =
                      recipe.type === 'protocol'
                        ? `/protocols/user/${recipe.id}`
                        : `/protocols/buffers/user/${recipe.id}`;
                    const title =
                      recipe.type === 'protocol'
                        ? (content as ProtocolContent).title
                        : (content as RecipeContent).name;

                    return (
                      <Link
                        key={recipe.id}
                        href={link}
                        className={`group flex h-full flex-col rounded-[var(--brand-border-radius-lg)] p-5 transition-[transform,border-color,box-shadow] duration-200 ease-[var(--brand-motion-ease-out)] hover:-translate-y-0.5 hover:border-[var(--brand-color-primary-border-hover)] hover:shadow-[var(--shadow-panel-strong)] motion-reduce:transform-none ${uiSurfaces.panel} ${uiSurfaces.focusRing}`}
                      >
                        <div className="mb-2.5 flex items-center justify-between gap-2 text-[length:var(--type-meta)]">
                          <span className={`inline-flex items-center gap-1.5 font-medium ${uiSurfaces.textInteractive}`}>
                            <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-primary)]" aria-hidden="true" />
                            <span>{recipe.type === 'protocol' ? '实验方案' : '缓冲液配方'}</span>
                          </span>
                          {content.category ? (
                            <span className={uiSurfaces.textSecondary}>{content.category}</span>
                          ) : null}
                        </div>

                        <h3
                          className={`mb-2 line-clamp-2 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
                        >
                          {title}
                        </h3>

                        {recipe.description ? (
                          <p className={`mb-4 line-clamp-2 text-[length:var(--type-card-body)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
                            {recipe.description}
                          </p>
                        ) : null}

                        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--brand-color-hairline)] pt-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <div className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--brand-color-bg-active)] text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)]">
                              匿
                            </div>
                            <span className={`truncate text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                              {displayName}
                            </span>
                          </div>
                          <span className="shrink-0 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)]">
                            查看详情 →
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeTab === 'protocols' ? (
            isCuratedProtocolsView ? (
              <div className="space-y-9 sm:space-y-12">
                {PROTOCOL_DISCIPLINE_GROUPS.map((group) => {
                  const featuredItems = group.featuredIds
                    .map((id) => protocolSummaryById.get(id))
                    .filter((item): item is ProtocolSummary => Boolean(item));

                  return (
                    <section key={group.id} aria-labelledby={`group-heading-${group.id}`}>
                      <div className="mb-3.5 flex items-end justify-between gap-4 border-b border-[var(--brand-color-hairline)] pb-2.5 sm:mb-4">
                        <div className="min-w-0">
                          <h2
                            id={`group-heading-${group.id}`}
                            className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}
                          >
                            {group.label}
                          </h2>
                          <p
                            className={`mt-1 hidden text-[length:var(--type-card-body)] sm:block ${uiSurfaces.textSecondary}`}
                          >
                            {group.description}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleGroupChange(group.id, true)}
                          className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1 text-[length:var(--type-button)] font-medium hover:underline hover:underline-offset-4 sm:min-h-[36px] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                        >
                          <span>查看本组方案</span>
                          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                        {featuredItems.map((item) => (
                          <ProtocolCard
                            key={item.id}
                            protocol={item}
                            href={`/protocols/${item.id}`}
                          />
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            ) : filteredProtocols.length > 0 ? (
              <div>
                {selectedCategory !== '全部' ? (
                  (() => {
                    const art = getProtocolCategoryArtworkSrc(selectedCategory);
                    const desc = getProtocolCategoryDescription(selectedCategory);
                    return art && desc ? (
                      <ProtocolListCategoryBanner
                        title={selectedCategory}
                        description={desc}
                        artworkSrc={art}
                      />
                    ) : null;
                  })()
                ) : activeDisciplineGroup ? (
                  <ProtocolListCategoryBanner
                    title={activeDisciplineGroup.label}
                    description={activeDisciplineGroup.description}
                    artworkSrc={getProtocolDisciplineArtworkSrc(activeDisciplineGroup.id)}
                  />
                ) : null}

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                  {paginatedProtocols.map((item) => (
                    <ProtocolCard
                      key={item.id}
                      protocol={item}
                      href={`/protocols/${item.id}${returnQuery}`}
                    />
                  ))}
                </div>

                <PaginationBar
                  page={safeProtocolPage}
                  totalPages={protocolTotalPages}
                  onPageChange={handlePageChange}
                />
              </div>
            ) : (
              <div className={`rounded-[var(--brand-border-radius-lg)] p-8 text-center ${uiSurfaces.panel}`}>
                <div className="libereal-icon-tile mx-auto mb-3 h-12 w-12">
                  <Search className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 className={`mb-1.5 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                  未找到匹配的实验方案
                </h2>
                <p className={`mb-4 text-[length:var(--type-card-body)] ${uiSurfaces.textSecondary}`}>
                  尝试输入英文缩写（如 SPR、AAV、OCR、PDO），或清除当前学科与难度筛选条件。
                </p>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}
                >
                  查看全部方案
                </button>
              </div>
            )
          ) : filteredBuffers.length > 0 ? (
            <div>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                {paginatedBuffers.map((item) => (
                  <BufferCard
                    key={item.id}
                    buffer={item}
                    href={`/protocols/buffers/${item.id}${returnQuery}`}
                  />
                ))}
              </div>

              <PaginationBar
                page={safeBufferPage}
                totalPages={bufferTotalPages}
                onPageChange={handlePageChange}
              />
            </div>
          ) : (
            <div className={`rounded-[var(--brand-border-radius-lg)] p-8 text-center ${uiSurfaces.panel}`}>
              <div className="libereal-icon-tile mx-auto mb-3 h-12 w-12">
                <Search className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className={`mb-1.5 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                未找到匹配的缓冲液配方
              </h2>
              <p className={`mb-4 text-[length:var(--type-card-body)] ${uiSurfaces.textSecondary}`}>
                试试输入常见缩写（如 HBSS、PBS、TBST、HBS-EP+、E3），或浏览全部分类。
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}
              >
                查看全部缓冲液
              </button>
            </div>
          )}
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}

export default function ProtocolsPage() {
  return (
    <Suspense fallback={<div className={`min-h-screen ${uiSurfaces.servicePage}`} />}>
      <ProtocolsContent />
    </Suspense>
  );
}
