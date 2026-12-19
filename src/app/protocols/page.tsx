'use client';

import { EmptyState } from '@/components/ui/EmptyState';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search, Users, X } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import BufferCard from '@/components/BufferCard';
import ProtocolCard from '@/components/ProtocolCard';
import SiteFooter from '@/components/SiteFooter';
import CalculatorsPanel from '@/components/calculators/CalculatorsPanel';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SpectrumViewer from '@/components/spectra/SpectrumViewer';
import type { ProtocolContent, RecipeContent, UserRecipe } from '@/components/community/types';
import { bufferCategories, bufferSummaries } from '@/data/buffers-summary';
import { protocolCategories, protocolSummaries, type ProtocolSummary } from '@/data/protocols-summary';
import { getProtocolGroupById, type ProtocolGroupId } from '@/data/protocol-groups';
import { uiSurfaces } from '@/lib/ui-surfaces';

type TabType = 'protocols' | 'buffers' | 'calculators' | 'community' | 'spectra';
type DifficultyFilter = '全部难度' | ProtocolSummary['difficulty'];

const VALID_TABS: readonly TabType[] = ['protocols', 'buffers', 'calculators', 'community', 'spectra'];
const DIFFICULTY_OPTIONS: readonly DifficultyFilter[] = ['全部难度', '基础', '中级', '高级'];

const TAB_ITEMS: { id: TabType; label: string; mobileSpan: string }[] = [
  { id: 'protocols', label: '实验方案', mobileSpan: 'col-span-2 sm:col-span-1' },
  { id: 'buffers', label: '缓冲液配制', mobileSpan: 'col-span-2 sm:col-span-1' },
  { id: 'calculators', label: '计算工具', mobileSpan: 'col-span-2 sm:col-span-1' },
  { id: 'community', label: '用户贡献', mobileSpan: 'col-span-3 sm:col-span-1' },
  { id: 'spectra', label: '荧光光谱', mobileSpan: 'col-span-3 sm:col-span-1' },
];

const PROTOCOL_KEYWORDS = ['Western Blot', 'ELISA', 'qRT-PCR', '流式', 'BCA', 'CCK-8', 'CRISPR'] as const;
const BUFFER_KEYWORDS = ['PBS', 'TBST', 'TAE', 'RIPA', 'TE', '抗原修复'] as const;
const COMMUNITY_KEYWORDS = ['神经元', '磷酸化', 'Western'] as const;

const DIFFICULTY_DOT_CLASS: Record<ProtocolSummary['difficulty'], string> = {
  基础: 'bg-[var(--brand-color-success)]',
  中级: 'bg-[var(--brand-color-warning)]',
  高级: 'bg-[var(--brand-color-error)]',
};

const MOBILE_CATEGORY_COLLAPSE_LIMIT = 6;

function isTabType(value: string | null): value is TabType {
  return value !== null && (VALID_TABS as readonly string[]).includes(value);
}

function isDifficultyFilter(value: string | null): value is DifficultyFilter {
  return value !== null && (DIFFICULTY_OPTIONS as readonly string[]).includes(value);
}

function buildProtocolsQuery(params: {
  tab: TabType;
  category: string;
  group?: ProtocolGroupId | null;
  difficulty: DifficultyFilter;
  q: string;
}): string {
  const sp = new URLSearchParams();
  if (params.tab !== 'protocols') sp.set('tab', params.tab);
  if (params.category && params.category !== '全部') {
    sp.set('category', params.category);
  } else if (params.tab === 'protocols' && params.group) {
    sp.set('group', params.group);
  }
  if (params.tab === 'protocols' && params.difficulty !== '全部难度') {
    sp.set('difficulty', params.difficulty);
  }
  const trimmedQ = params.q.trim();
  if (trimmedQ) sp.set('q', trimmedQ);
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

function ProtocolsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const tabParam = searchParams.get('tab');
  const activeTab: TabType = isTabType(tabParam) ? tabParam : 'protocols';

  const categories = activeTab === 'protocols'
    ? protocolCategories
    : activeTab === 'buffers'
      ? bufferCategories
      : [];

  const rawCategory = searchParams.get('category');
  const selectedCategory = rawCategory && categories.some((c) => c.name === rawCategory)
    ? rawCategory
    : '全部';

  const rawGroup = searchParams.get('group');
  const selectedGroup =
    activeTab === 'protocols' && selectedCategory === '全部'
      ? getProtocolGroupById(rawGroup)
      : null;

  const rawDifficulty = searchParams.get('difficulty');
  const selectedDifficulty: DifficultyFilter =
    activeTab === 'protocols' && isDifficultyFilter(rawDifficulty) ? rawDifficulty : '全部难度';

  const urlQuery = searchParams.get('q') ?? '';
  const [searchQuery, setSearchQuery] = useState(urlQuery);
  const [showAllMobileCategories, setShowAllMobileCategories] = useState(false);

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
    category?: string;
    group?: ProtocolGroupId | null;
    difficulty?: DifficultyFilter;
    q?: string;
  }) => {
    const query = buildProtocolsQuery({
      tab: next.tab ?? activeTab,
      category: next.category ?? selectedCategory,
      group: 'group' in next ? next.group : (selectedGroup?.id ?? null),
      difficulty: next.difficulty ?? selectedDifficulty,
      q: next.q ?? searchQuery,
    });
    router.replace(`/protocols${query}`, { scroll: false });
  };

  const handleTabChange = (tab: TabType) => {
    setSearchQuery('');
    setShowAllMobileCategories(false);
    updateRouteParams({
      tab,
      category: '全部',
      group: null,
      difficulty: '全部难度',
      q: '',
    });
  };

  const handleCategoryChange = (category: string) => {
    updateRouteParams({ category, group: null });
  };

  const handleClearGroup = () => {
    updateRouteParams({ group: null });
  };

  const handleDifficultyChange = (difficulty: DifficultyFilter) => {
    updateRouteParams({ difficulty });
  };

  const handleKeywordClick = (keyword: string) => {
    const nextQ = searchQuery.trim().toLowerCase() === keyword.toLowerCase() ? '' : keyword;
    setSearchQuery(nextQ);
    updateRouteParams({ q: nextQ });
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    updateRouteParams({ q: '' });
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    updateRouteParams({ category: '全部', group: null, difficulty: '全部难度', q: '' });
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredProtocols = protocolSummaries.filter((p) => {
    const matchCategory =
      selectedCategory !== '全部'
        ? p.category === selectedCategory
        : selectedGroup
          ? (selectedGroup.categories as readonly string[]).includes(p.category)
          : true;
    const matchDifficulty = selectedDifficulty === '全部难度' || p.difficulty === selectedDifficulty;
    const matchSearch =
      !normalizedQuery ||
      p.title.toLowerCase().includes(normalizedQuery) ||
      p.description.toLowerCase().includes(normalizedQuery) ||
      p.category.toLowerCase().includes(normalizedQuery);
    return matchCategory && matchDifficulty && matchSearch;
  });

  const filteredBuffers = bufferSummaries.filter((b) => {
    const matchCategory = selectedCategory === '全部' || b.category === selectedCategory;
    const matchSearch =
      !normalizedQuery ||
      b.name.toLowerCase().includes(normalizedQuery) ||
      b.description.toLowerCase().includes(normalizedQuery) ||
      b.category.toLowerCase().includes(normalizedQuery);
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

  const returnQuery = buildProtocolsQuery({
    tab: activeTab,
    category: selectedCategory,
    group: selectedGroup?.id ?? null,
    difficulty: selectedDifficulty,
    q: searchQuery,
  });

  const showSearchBar =
    activeTab === 'protocols' || activeTab === 'buffers' || activeTab === 'community';
  const showCategoryBar = activeTab === 'protocols' || activeTab === 'buffers';

  const keywords =
    activeTab === 'protocols'
      ? PROTOCOL_KEYWORDS
      : activeTab === 'buffers'
        ? BUFFER_KEYWORDS
        : COMMUNITY_KEYWORDS;

  const searchPlaceholder =
    activeTab === 'protocols'
      ? '搜索实验方案名称、原理或所属分类…'
      : activeTab === 'buffers'
        ? '搜索缓冲液名称、成分或适用场景…'
        : '搜索用户分享的实验方案或配方…';

  const hasActiveFilter =
    Boolean(normalizedQuery) ||
    selectedCategory !== '全部' ||
    Boolean(selectedGroup) ||
    (activeTab === 'protocols' && selectedDifficulty !== '全部难度');

  const canCollapseCategories = categories.length > MOBILE_CATEGORY_COLLAPSE_LIMIT;

  return (
    <>
      <AdaptiveHeader showNav={true} />

      <div className={`min-h-screen overflow-x-clip pb-20 lg:pb-8 ${uiSurfaces.servicePage}`}>
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
          <Breadcrumb
            items={[
              { label: '首页', href: '/' },
              { label: '实验方案库' },
            ]}
          />

          <header className="mb-6">
            <h1 className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}>
              实验方案库
            </h1>
          </header>

          {/* 5 primary tabs: 3 + 2 grid on mobile (<640px) for zero right-edge overflow, 5 columns on sm+ */}
          <div
            role="tablist"
            aria-label="实验方案库板块"
            className="mb-5 grid grid-cols-6 gap-2 sm:grid-cols-5"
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
                  className={`${tab.mobileSpan} flex min-h-[44px] w-full items-center justify-center rounded-[var(--brand-border-radius)] border px-2 text-center text-[length:var(--type-button)] font-medium leading-[1.2] transition-colors sm:px-3 ${uiSurfaces.focusRing} ${
                    isActive
                      ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                      : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-primary-border-hover)] hover:text-[var(--brand-color-text)]`
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Context-aware search bar (hidden on calculators & spectra) */}
          {showSearchBar ? (
            <section
              aria-label="检索与常用实验关键词"
              className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}
            >
              <div className="relative">
                <Search
                  size={18}
                  aria-hidden="true"
                  className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 ${uiSurfaces.textInteractive}`}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      updateRouteParams({ q: searchQuery });
                    }
                  }}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  className={`w-full py-2.5 pl-10 pr-11 text-[length:var(--type-body)] ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    aria-label="清空搜索内容"
                    className={`absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[var(--brand-border-radius-sm)] ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                  常用关键词：
                </span>
                {keywords.map((kw) => {
                  const isKwActive = normalizedQuery === kw.toLowerCase();
                  return (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => handleKeywordClick(kw)}
                      className={`inline-flex min-h-[44px] items-center rounded-[var(--brand-border-radius-pill)] border px-3.5 text-[length:var(--type-meta)] font-medium transition-colors sm:min-h-[36px] ${uiSurfaces.focusRing} ${
                        isKwActive
                          ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                          : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-primary-border-hover)]'
                      }`}
                    >
                      {kw}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Category + Difficulty filters (wrap cleanly on 390px without horizontal overflow) */}
          {showCategoryBar ? (
            <div className="mb-6 space-y-3">
              <div className="flex flex-wrap items-center gap-2" aria-label="按实验分类筛选">
                {categories.map((cat, idx) => {
                  const isActive =
                    cat.name === '全部'
                      ? selectedCategory === '全部' && !selectedGroup
                      : selectedCategory === cat.name;
                  const hiddenOnMobile =
                    canCollapseCategories &&
                    !showAllMobileCategories &&
                    idx >= MOBILE_CATEGORY_COLLAPSE_LIMIT &&
                    !isActive;

                  return (
                    <span key={cat.name} className={hiddenOnMobile ? 'hidden sm:inline-flex' : 'contents'}>
                      <button
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => handleCategoryChange(cat.name)}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius-pill)] border px-3.5 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                          isActive
                            ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                            : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-primary-border-hover)] hover:text-[var(--brand-color-text)]`
                        }`}
                      >
                        <span>{cat.name}</span>
                      </button>
                      {cat.name === '全部' && activeTab === 'protocols' && selectedGroup ? (
                        <button
                          type="button"
                          aria-pressed={true}
                          aria-label={`清除分组筛选：${selectedGroup.label}`}
                          onClick={handleClearGroup}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius-pill)] border border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] px-3.5 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-primary-text)] transition-colors ${uiSurfaces.focusRing}`}
                        >
                          <span>{selectedGroup.label}</span>
                          <X size={14} aria-hidden="true" />
                        </button>
                      ) : null}
                    </span>
                  );
                })}

                {canCollapseCategories ? (
                  <button
                    type="button"
                    onClick={() => setShowAllMobileCategories((prev) => !prev)}
                    className={`inline-flex min-h-[44px] items-center rounded-[var(--brand-border-radius-pill)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3.5 text-[length:var(--type-meta)] font-medium sm:hidden ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                  >
                    {showAllMobileCategories
                      ? '收起部分分类'
                      : '展开全部分类'}
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                {activeTab === 'protocols' ? (
                  <div
                    role="group"
                    aria-label="按实验难度筛选"
                    className={`inline-flex flex-wrap items-center gap-1 rounded-[var(--brand-border-radius)] p-1 ${uiSurfaces.panel}`}
                  >
                    {DIFFICULTY_OPTIONS.map((diff) => {
                      const isActive = selectedDifficulty === diff;
                      return (
                        <button
                          key={diff}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => handleDifficultyChange(diff)}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius-sm)] px-3 text-[length:var(--type-meta)] font-medium transition-colors sm:min-h-[36px] ${uiSurfaces.focusRing} ${
                            isActive
                              ? 'bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                              : `${uiSurfaces.textSecondary} hover:bg-[var(--brand-color-bg-hover)]`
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
                ) : (
                  <div />
                )}

                {hasActiveFilter ? (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className={`min-h-[44px] px-1 text-[length:var(--type-meta)] underline sm:min-h-[36px] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    重置筛选
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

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
                        className={`min-h-[44px] rounded-[var(--brand-border-radius-pill)] border px-3.5 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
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
                <div role="status" aria-label="正在加载用户贡献" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                  body={normalizedQuery
                    ? '尝试更换其他关键词，或清空搜索查看所有公开分享。'
                    : '登录后可在个人中心的「我的实验方案 / 我的配方」中整理并公开分享实验室验证过的实用流程与技巧。'}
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

                        <h3 className={`mb-2 line-clamp-2 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}>
                          {title}
                        </h3>

                        {recipe.description ? (
                          <p className={`mb-4 line-clamp-2 text-[length:var(--type-card-body)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
                            {recipe.description}
                          </p>
                        ) : null}

                        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--brand-color-hairline)] pt-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <div className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--brand-color-primary-bg)] text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)]">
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
            filteredProtocols.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredProtocols.map((item) => (
                  <ProtocolCard
                    key={item.id}
                    protocol={item}
                    href={`/protocols/${item.id}${returnQuery}`}
                  />
                ))}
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
                  尝试更换关键词，或清除当前分类与难度筛选条件。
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
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredBuffers.map((item) => (
                <BufferCard
                  key={item.id}
                  buffer={item}
                  href={`/protocols/buffers/${item.id}${returnQuery}`}
                />
              ))}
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
                试试输入常见缩写（如 PBS、TBST、TAE、RIPA），或浏览全部分类。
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
