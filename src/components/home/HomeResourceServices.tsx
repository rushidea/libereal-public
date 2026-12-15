'use client';

import {
  createElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Dna,
  ExternalLink,
  FlaskConical,
  Pause,
  Play,
  Sparkles,
  Wrench,
} from 'lucide-react';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import Reveal from '@/components/home/Reveal';
import { getIcon } from '@/data/home-resources';
import { protocolSummaries, type ProtocolSummary } from '@/data/protocols-summary';
import { getUniquePublicTools, TOOL_LAYOUT_GROUPS, type PublicToolItem, type ToolGroupId } from '@/lib/public-tools';
import { getToolFaviconSrc } from '@/lib/tool-favicon';
import { uiSurfaces } from '@/lib/ui-surfaces';
import styles from './HomeResourceServices.module.css';

const PROTOCOL_PAGE_SIZE = 4;
const TOOL_PAGE_SIZE = 4;
const PROTOCOL_AUTO_ADVANCE_MS = 6500;
const TOOL_AUTO_ADVANCE_MS = 8200;
const TOUCH_HOLD_MS = 10000;

const interactiveText = `${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.textInteractiveActive}`;

const BANNER_IMAGES = {
  methods: {
    day: '/images/home/resource-methods-wide-day.webp',
    night: '/images/home/resource-methods-wide-night.webp',
    alt: '实验记录本、流程图平板与离心管架工作台',
  },
  tools: {
    day: '/images/home/resource-tools-wide-day.webp',
    night: '/images/home/resource-tools-wide-night.webp',
    alt: '生物医学文献与开源分析工具双屏工作站',
  },
  support: {
    day: '/images/home/resource-support-wide-day.webp',
    night: '/images/home/resource-support-wide-night.webp',
    alt: '缓冲液试剂瓶、荧光比色皿与实验移液器工作台',
  },
} as const;

type SupportItem = {
  label: string;
  desc: string;
  icon: LucideIcon;
  href: string;
};

const SUPPORT_ITEMS: SupportItem[] = [
  {
    label: '计算工具',
    desc: '摩尔浓度、稀释倍数与离心换算',
    icon: Calculator,
    href: '/support?tab=calculators',
  },
  {
    label: '荧光光谱',
    desc: '激发发射波长与多色通道查看',
    icon: Sparkles,
    href: '/support?tab=spectra',
  },
  {
    label: '缓冲液配制',
    desc: '常用实验缓冲液配方与 pH 速查',
    icon: FlaskConical,
    href: '/support?tab=buffers',
  },
  {
    label: 'CD 分子（HLDA）查询',
    desc: '人类白细胞分化抗原表位检索',
    icon: Dna,
    href: '/support?tab=cd-markers',
  },
];

type CompactCategoryTab = {
  id: string;
  label: string;
};

const PROTOCOL_HOME_GROUPS = [
  { id: 'molecular', label: '分子与基因', categories: ['分子生物学'] },
  { id: 'protein-immune', label: '蛋白与免疫', categories: ['蛋白检测', '免疫检测', '蛋白研究', '放射免疫'] },
  { id: 'cell-imaging', label: '细胞与成像', categories: ['细胞培养', '细胞成像', '细胞结构与功能'] },
  { id: 'single-cell-flow', label: '单细胞与分选', categories: ['细胞分析', '单细胞分析', '磁珠分选', '细胞分离'] },
] as const;

type ProtocolGroupFilter = 'all' | (typeof PROTOCOL_HOME_GROUPS)[number]['id'];
type ToolGroupFilter = 'all' | ToolGroupId;

function isExternalHref(href: string) {
  return href.startsWith('http://') || href.startsWith('https://');
}

function CompactCategoryStrip({
  tabs,
  activeId,
  ariaLabel,
  onSelect,
}: {
  tabs: readonly CompactCategoryTab[];
  activeId: string;
  ariaLabel: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="-mx-0.5 flex items-center gap-1.5 overflow-x-auto px-0.5 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(tab.id)}
            className={`inline-flex min-h-[44px] flex-shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 text-[11px] font-medium transition sm:min-h-[28px] ${uiSurfaces.focusRing} ${
              active
                ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] shadow-sm'
                : `border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] ${uiSurfaces.mutedText} hover:border-[var(--brand-color-primary)]/40 hover:text-[var(--brand-color-text)]`
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

function subscribeReducedMotion(onChange: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

function getReducedMotionSnapshot() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function subscribeDocumentVisibility(onChange: () => void) {
  if (typeof document === 'undefined') {
    return () => {};
  }
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

function getDocumentVisibleSnapshot() {
  if (typeof document === 'undefined') {
    return true;
  }
  return document.visibilityState !== 'hidden';
}

function useAutoAdvancePage({
  totalPages,
  intervalMs,
  reducedMotion,
  documentVisible,
}: {
  totalPages: number;
  intervalMs: number;
  reducedMotion: boolean;
  documentVisible: boolean;
}) {
  const [page, setPage] = useState(0);
  const [cycleKey, setCycleKey] = useState(0);
  const [isUserPaused, setIsUserPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isTouchHolding, setIsTouchHolding] = useState(false);
  const [isInViewport, setIsInViewport] = useState(true);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const remainingMsRef = useRef(intervalMs);
  const startedAtRef = useRef<number | null>(null);
  const touchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsInViewport(entry.isIntersecting);
        }
      },
      { threshold: 0.2 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (touchTimerRef.current !== null) {
        window.clearTimeout(touchTimerRef.current);
      }
    };
  }, []);

  const isAutoPlayEnabled = totalPages > 1 && !reducedMotion && !isUserPaused;
  const isActivelyRunning =
    isAutoPlayEnabled && documentVisible && isInViewport && !isHovered && !isFocused && !isTouchHolding;

  useEffect(() => {
    if (!isActivelyRunning) {
      return;
    }
    startedAtRef.current = Date.now();
    const waitMs = Math.max(50, remainingMsRef.current);
    const id = window.setTimeout(() => {
      startedAtRef.current = null;
      remainingMsRef.current = intervalMs;
      setPage((prev) => (prev + 1) % totalPages);
      setCycleKey((k) => k + 1);
    }, waitMs);

    return () => {
      window.clearTimeout(id);
      if (startedAtRef.current !== null) {
        const elapsed = Date.now() - startedAtRef.current;
        remainingMsRef.current = Math.max(50, remainingMsRef.current - elapsed);
        startedAtRef.current = null;
      }
    };
  }, [isActivelyRunning, totalPages, intervalMs, cycleKey]);

  const setManualPage = (nextPage: number) => {
    startedAtRef.current = null;
    remainingMsRef.current = intervalMs;
    setPage(((nextPage % totalPages) + totalPages) % totalPages);
    setCycleKey((k) => k + 1);
  };

  const toggleUserPaused = () => {
    if (isUserPaused) {
      startedAtRef.current = null;
      remainingMsRef.current = intervalMs;
      setCycleKey((k) => k + 1);
      setIsUserPaused(false);
    } else {
      setIsUserPaused(true);
    }
  };

  const handleMouseEnter = () => setIsHovered(true);
  const handleMouseLeave = () => setIsHovered(false);
  const handleFocusCapture = () => setIsFocused(true);
  const handleBlurCapture = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsFocused(false);
    }
  };
  const handleTouchStart = () => {
    setIsTouchHolding(true);
    if (touchTimerRef.current !== null) {
      window.clearTimeout(touchTimerRef.current);
    }
    touchTimerRef.current = window.setTimeout(() => {
      touchTimerRef.current = null;
      setIsTouchHolding(false);
    }, TOUCH_HOLD_MS);
  };

  return {
    cardRef,
    page,
    cycleKey,
    isUserPaused,
    isAutoPlayEnabled,
    isActivelyRunning,
    setManualPage,
    toggleUserPaused,
    handleMouseEnter,
    handleMouseLeave,
    handleFocusCapture,
    handleBlurCapture,
    handleTouchStart,
  };
}

function paginateItems<T>(items: T[], pageIndex: number, pageSize: number): {
  items: T[];
  page: number;
  totalPages: number;
} {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = ((pageIndex % totalPages) + totalPages) % totalPages;
  const start = safePage * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page: safePage,
    totalPages,
  };
}

/**
 * Pixel-aligned day/night laboratory banner. Both layers stay mounted so toggling
 * `html.dark` crossfades the room and screen lighting smoothly without layout shift.
 */
function DualLightingBanner({
  daySrc,
  nightSrc,
  alt,
  sizes,
  className = '',
}: {
  daySrc: string;
  nightSrc: string;
  alt: string;
  sizes: string;
  className?: string;
}) {
  return (
    <div className={`relative overflow-hidden bg-[var(--brand-color-bg-subtle)] ${className}`}>
      <Image
        src={daySrc}
        alt={alt}
        fill
        sizes={sizes}
        className="object-cover object-center"
      />
      <Image
        src={nightSrc}
        alt=""
        aria-hidden="true"
        fill
        sizes={sizes}
        className="object-cover object-center opacity-0 dark:opacity-100 motion-safe:transition-opacity motion-safe:duration-700 motion-safe:ease-[var(--brand-motion-ease-out)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[var(--brand-color-bg-container)]/35 to-transparent"
      />
    </div>
  );
}

function CompactPager({
  page,
  totalPages,
  onChange,
  prevLabel,
  nextLabel,
  isPaused = false,
  onTogglePause,
  pauseLabel,
  resumeLabel,
  showPauseToggle = false,
}: {
  page: number;
  totalPages: number;
  onChange: (nextPage: number) => void;
  prevLabel: string;
  nextLabel: string;
  isPaused?: boolean;
  onTogglePause?: () => void;
  pauseLabel?: string;
  resumeLabel?: string;
  showPauseToggle?: boolean;
}) {
  const buttonClass = `inline-flex h-11 w-11 items-center justify-center rounded-md border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-container)] transition-colors hover:bg-[var(--brand-color-bg-hover)] motion-safe:active:scale-[0.97] sm:h-8 sm:w-8 ${interactiveText} ${uiSurfaces.focusRing}`;

  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        type="button"
        aria-label={prevLabel}
        onClick={() => onChange((page - 1 + totalPages) % totalPages)}
        className={buttonClass}
      >
        <ChevronLeft size={14} aria-hidden="true" />
      </button>
      <span
        aria-live="polite"
        className={`min-w-[3.25rem] text-center text-[length:var(--type-meta)] font-normal tabular-nums ${uiSurfaces.mutedText}`}
      >
        {page + 1} / {totalPages}
      </span>
      <button
        type="button"
        aria-label={nextLabel}
        onClick={() => onChange((page + 1) % totalPages)}
        className={buttonClass}
      >
        <ChevronRight size={14} aria-hidden="true" />
      </button>
      {showPauseToggle && onTogglePause ? (
        <button
          type="button"
          aria-label={isPaused ? resumeLabel : pauseLabel}
          aria-pressed={isPaused}
          title={isPaused ? '继续自动切换' : '暂停自动切换'}
          onClick={onTogglePause}
          className={buttonClass}
        >
          {isPaused ? <Play size={12} aria-hidden="true" /> : <Pause size={12} aria-hidden="true" />}
        </button>
      ) : null}
    </div>
  );
}

function PaginatedResourceCard({
  cardRef,
  title,
  countLabel,
  subtitle,
  banner,
  categoryStrip,
  contentKey,
  page,
  totalPages,
  onPageChange,
  prevLabel,
  nextLabel,
  viewAllHref,
  viewAllLabel,
  preventSnippet = false,
  intervalMs,
  progressCycleKey,
  showProgress,
  isActivelyRunning,
  isUserPaused,
  showPauseToggle,
  onTogglePause,
  pauseLabel,
  resumeLabel,
  progressTestId,
  onMouseEnter,
  onMouseLeave,
  onFocusCapture,
  onBlurCapture,
  onTouchStart,
  children,
}: {
  cardRef: RefObject<HTMLDivElement | null>;
  title: string;
  countLabel: string;
  subtitle: string;
  banner: { day: string; night: string; alt: string };
  categoryStrip?: ReactNode;
  contentKey?: string | number;
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  prevLabel: string;
  nextLabel: string;
  viewAllHref: string;
  viewAllLabel: string;
  preventSnippet?: boolean;
  intervalMs: number;
  progressCycleKey: number;
  showProgress: boolean;
  isActivelyRunning: boolean;
  isUserPaused: boolean;
  showPauseToggle: boolean;
  onTogglePause: () => void;
  pauseLabel: string;
  resumeLabel: string;
  progressTestId: string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocusCapture: () => void;
  onBlurCapture: (event: FocusEvent<HTMLDivElement>) => void;
  onTouchStart: () => void;
  children: ReactNode;
}) {
  return (
    <div
      ref={cardRef}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onFocusCapture={onFocusCapture}
      onBlurCapture={onBlurCapture}
      onTouchStart={onTouchStart}
      className={`flex h-full flex-col overflow-hidden rounded-xl ${uiSurfaces.panel}`}
      data-nosnippet={preventSnippet ? '' : undefined}
    >
      <DualLightingBanner
        daySrc={banner.day}
        nightSrc={banner.night}
        alt={banner.alt}
        sizes="(min-width: 1024px) 560px, 100vw"
        className="aspect-[3.65/1] w-full border-b border-[var(--brand-color-hairline)]"
      />
      <div className="border-b border-[var(--brand-color-hairline)] px-4 pb-3 pt-3.5 sm:px-5 sm:pt-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3
            className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
          >
            {title}
          </h3>
          <span className={`flex-shrink-0 text-[length:var(--type-meta)] font-normal tabular-nums ${uiSurfaces.mutedText}`}>
            {countLabel}
          </span>
        </div>
        <p className={`mt-1 text-[length:var(--type-card-body)] font-normal leading-[1.55] ${uiSurfaces.textSecondary}`}>
          {subtitle}
        </p>
        {categoryStrip ? <div className="mt-2.5">{categoryStrip}</div> : null}
      </div>
      <div className="min-h-[16rem] flex-1">
        <div key={contentKey ?? page} className={`divide-y divide-[var(--brand-color-hairline)] ${styles.pageEnter}`}>
          {children}
        </div>
      </div>
      <div className="relative mt-auto flex items-center justify-between gap-3 border-t border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-4 py-2.5 sm:px-5">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] overflow-hidden">
          {showProgress ? (
            <div
              key={progressCycleKey}
              data-testid={progressTestId}
              data-running={isActivelyRunning ? 'true' : 'false'}
              className={`h-full w-full bg-[var(--brand-color-primary)]/55 dark:bg-[var(--brand-color-primary)]/70 ${styles.progressBar}`}
              style={{
                animationDuration: `${intervalMs}ms`,
                animationPlayState: isActivelyRunning ? 'running' : 'paused',
              }}
            />
          ) : null}
        </div>
        <CompactPager
          page={page}
          totalPages={totalPages}
          onChange={onPageChange}
          prevLabel={prevLabel}
          nextLabel={nextLabel}
          isPaused={isUserPaused}
          onTogglePause={onTogglePause}
          pauseLabel={pauseLabel}
          resumeLabel={resumeLabel}
          showPauseToggle={showPauseToggle}
        />
        <Link
          href={viewAllHref}
          className={`group/cta inline-flex min-h-[44px] items-center gap-1.5 text-[length:var(--type-card-button)] font-medium transition-colors sm:min-h-[32px] ${interactiveText} ${uiSurfaces.focusRing}`}
        >
          <span>{viewAllLabel}</span>
          <ArrowRight
            size={13}
            aria-hidden="true"
            className="motion-safe:transition-transform motion-safe:group-hover/cta:translate-x-0.5"
          />
        </Link>
      </div>
    </div>
  );
}

function ProtocolRow({ protocol }: { protocol: ProtocolSummary }) {
  const Icon = getIcon(protocol.icon);
  return (
    <Link
      href={`/protocols/${protocol.id}`}
      className={`group flex min-h-[56px] touch-manipulation items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--brand-color-bg-hover)] sm:px-5 ${uiSurfaces.focusRing}`}
    >
      <div className={`h-8 w-8 flex-shrink-0 ${uiSurfaces.iconTile}`}>
        {createElement(Icon, { size: 16, 'aria-hidden': true })}
      </div>
      <div className="min-w-0 flex-1">
        <h4
          className={`truncate text-[length:var(--type-card-title-compact)] font-medium leading-[1.35] ${uiSurfaces.titleText}`}
        >
          {protocol.title}
        </h4>
        <p className={`mt-0.5 truncate text-[length:var(--type-meta)] font-normal leading-snug ${uiSurfaces.mutedText}`}>
          {protocol.category} · {protocol.difficulty} · {protocol.duration}
        </p>
      </div>
      <ChevronRight
        size={15}
        aria-hidden="true"
        className={`flex-shrink-0 opacity-75 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 ${interactiveText}`}
      />
    </Link>
  );
}

function PublicToolIcon({ tool }: { tool: PublicToolItem }) {
  const iconSrc = getToolFaviconSrc(tool.href, tool.iconUrl);
  if (!iconSrc) {
    return <Wrench aria-hidden="true" className="h-4 w-4" />;
  }

  return (
    <span
      aria-hidden="true"
      className="block h-5 w-5 rounded-[4px] bg-contain bg-center bg-no-repeat"
      style={{ backgroundImage: `url("${iconSrc}")` }}
    />
  );
}

function PublicToolRow({ tool }: { tool: PublicToolItem }) {
  const external = isExternalHref(tool.href);
  const rowClassName = `group flex min-h-[56px] touch-manipulation items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--brand-color-bg-hover)] sm:px-5 ${uiSurfaces.focusRing}`;
  const metaParts = [tool.category];
  if (tool.licenseLabel) metaParts.push(tool.licenseLabel);
  if (tool.accessNote) metaParts.push(tool.accessNote);

  const content = (
    <>
      <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border border-[var(--brand-color-hairline)] bg-white/95 text-[var(--brand-color-text-interactive)] shadow-sm dark:bg-white/92 dark:ring-1 dark:ring-inset dark:ring-white/15">
        <PublicToolIcon tool={tool} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <h4
            className={`truncate text-[length:var(--type-card-title-compact)] font-medium leading-[1.35] ${uiSurfaces.titleText}`}
          >
            {tool.label}
          </h4>
          <span className={`flex-shrink-0 text-[length:var(--type-meta)] font-normal ${uiSurfaces.mutedText}`}>
            {metaParts.join(' · ')}
          </span>
        </div>
        <p
          className={`mt-0.5 truncate text-[length:var(--type-meta)] font-normal leading-snug ${uiSurfaces.textSecondary}`}
          title={tool.description}
        >
          {tool.description}
        </p>
      </div>
      {external ? (
        <ExternalLink
          size={14}
          aria-hidden="true"
          className={`flex-shrink-0 opacity-75 motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5 ${interactiveText}`}
        />
      ) : (
        <ChevronRight
          size={15}
          aria-hidden="true"
          className={`flex-shrink-0 opacity-75 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 ${interactiveText}`}
        />
      )}
    </>
  );

  if (external) {
    return (
      <a href={tool.href} target="_blank" rel="noopener noreferrer" className={rowClassName}>
        {content}
      </a>
    );
  }

  return (
    <Link href={tool.href} className={rowClassName}>
      {content}
    </Link>
  );
}

function SupportStripCard({ item }: { item: SupportItem }) {
  return (
    <Link
      href={item.href}
      className={`group flex min-h-[68px] touch-manipulation items-start gap-3 border-[var(--brand-color-hairline)] p-4 transition-colors hover:bg-[var(--brand-color-bg-hover)] sm:[&:nth-child(even)]:border-l sm:[&:nth-child(n+3)]:border-t lg:[&:nth-child(n+3)]:border-t-0 lg:[&:not(:first-child)]:border-l ${uiSurfaces.focusRing}`}
    >
      <div className={`mt-0.5 h-9 w-9 flex-shrink-0 ${uiSurfaces.iconTile}`}>
        {createElement(item.icon, { size: 17, 'aria-hidden': true })}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1">
          <h4 className={`truncate text-[length:var(--type-card-title-compact)] font-medium leading-[1.35] ${uiSurfaces.titleText}`}>
            {item.label}
          </h4>
          <ChevronRight
            size={15}
            aria-hidden="true"
            className={`flex-shrink-0 opacity-65 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 ${interactiveText}`}
          />
        </div>
        <p className={`mt-1 text-[length:var(--type-meta)] font-normal leading-snug ${uiSurfaces.mutedText}`}>
          {item.desc}
        </p>
      </div>
    </Link>
  );
}

export default function HomeResourceServices() {
  const allTools = useMemo(() => getUniquePublicTools(), []);
  const [selectedProtocolGroup, setSelectedProtocolGroup] = useState<ProtocolGroupFilter>('all');
  const [selectedToolGroup, setSelectedToolGroup] = useState<ToolGroupFilter>('all');

  const protocolCategoryTabs = useMemo<CompactCategoryTab[]>(() => {
    const activeGroups = PROTOCOL_HOME_GROUPS.filter((group) =>
      protocolSummaries.some((p) => (group.categories as readonly string[]).includes(p.category)),
    );
    return [{ id: 'all', label: '全部' }, ...activeGroups.map((group) => ({ id: group.id, label: group.label }))];
  }, []);

  const toolCategoryTabs = useMemo<CompactCategoryTab[]>(() => {
    const activeGroups = TOOL_LAYOUT_GROUPS.filter((group) =>
      allTools.some((tool) => tool.groupId === group.id),
    );
    return [{ id: 'all', label: '全部' }, ...activeGroups.map((group) => ({ id: group.id, label: group.shortLabel }))];
  }, [allTools]);

  const filteredProtocols = useMemo(() => {
    if (selectedProtocolGroup === 'all') return protocolSummaries;
    const matched = PROTOCOL_HOME_GROUPS.find((group) => group.id === selectedProtocolGroup);
    if (!matched) return protocolSummaries;
    return protocolSummaries.filter((p) => (matched.categories as readonly string[]).includes(p.category));
  }, [selectedProtocolGroup]);

  const tools = useMemo(() => {
    if (selectedToolGroup === 'all') return allTools;
    return allTools.filter((tool) => tool.groupId === selectedToolGroup);
  }, [allTools, selectedToolGroup]);

  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );
  const documentVisible = useSyncExternalStore(
    subscribeDocumentVisibility,
    getDocumentVisibleSnapshot,
    () => true,
  );

  const protocolTotalPages = Math.max(1, Math.ceil(filteredProtocols.length / PROTOCOL_PAGE_SIZE));
  const toolTotalPages = Math.max(1, Math.ceil(tools.length / TOOL_PAGE_SIZE));

  const protocolTimer = useAutoAdvancePage({
    totalPages: protocolTotalPages,
    intervalMs: PROTOCOL_AUTO_ADVANCE_MS,
    reducedMotion,
    documentVisible,
  });
  const toolTimer = useAutoAdvancePage({
    totalPages: toolTotalPages,
    intervalMs: TOOL_AUTO_ADVANCE_MS,
    reducedMotion,
    documentVisible,
  });

  const handleSelectProtocolGroup = (id: string) => {
    setSelectedProtocolGroup(id as ProtocolGroupFilter);
    protocolTimer.setManualPage(0);
  };

  const handleSelectToolGroup = (id: string) => {
    setSelectedToolGroup(id as ToolGroupFilter);
    toolTimer.setManualPage(0);
  };

  const protocolSlice = paginateItems(filteredProtocols, protocolTimer.page, PROTOCOL_PAGE_SIZE);
  const toolSlice = paginateItems(tools, toolTimer.page, TOOL_PAGE_SIZE);

  return (
    <section className="px-4 py-12 sm:py-16">
      <div className="mx-auto max-w-6xl">
        <Reveal>
          <HomeSectionHeader
            title="资源与服务"
            subtitle="常用实验指南、开源分析工具与站内计算检索，一站直达。"
            className="mb-6 sm:mb-8"
          />
        </Reveal>

        <Reveal className="space-y-5" stagger={80}>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <PaginatedResourceCard
              cardRef={protocolTimer.cardRef}
              title="实验方法"
              countLabel={`${filteredProtocols.length} 篇指南`}
              subtitle="从基础入手，熟悉标准实验流程，助您轻松科研起步。"
              banner={BANNER_IMAGES.methods}
              categoryStrip={
                <CompactCategoryStrip
                  tabs={protocolCategoryTabs}
                  activeId={selectedProtocolGroup}
                  ariaLabel="筛选实验方法分类"
                  onSelect={handleSelectProtocolGroup}
                />
              }
              contentKey={`${selectedProtocolGroup}-${protocolSlice.page}`}
              page={protocolSlice.page}
              totalPages={protocolSlice.totalPages}
              onPageChange={protocolTimer.setManualPage}
              prevLabel="上一组实验方法"
              nextLabel="下一组实验方法"
              viewAllHref="/support?tab=protocols"
              viewAllLabel="浏览全部方案"
              intervalMs={PROTOCOL_AUTO_ADVANCE_MS}
              progressCycleKey={protocolTimer.cycleKey}
              showProgress={protocolTimer.isAutoPlayEnabled}
              isActivelyRunning={protocolTimer.isActivelyRunning}
              isUserPaused={protocolTimer.isUserPaused}
              showPauseToggle={protocolTotalPages > 1 && !reducedMotion}
              onTogglePause={protocolTimer.toggleUserPaused}
              pauseLabel="暂停自动切换实验方法"
              resumeLabel="继续自动切换实验方法"
              progressTestId="protocols-auto-progress"
              onMouseEnter={protocolTimer.handleMouseEnter}
              onMouseLeave={protocolTimer.handleMouseLeave}
              onFocusCapture={protocolTimer.handleFocusCapture}
              onBlurCapture={protocolTimer.handleBlurCapture}
              onTouchStart={protocolTimer.handleTouchStart}
            >
              {protocolSlice.items.map((protocol) => (
                <ProtocolRow key={protocol.id} protocol={protocol} />
              ))}
            </PaginatedResourceCard>

            <PaginatedResourceCard
              cardRef={toolTimer.cardRef}
              title="公共分析工具"
              countLabel={`${tools.length} 个开源/免费工具`}
              subtitle="精选开源和免费科研分析工具，减少商业软件开支。"
              banner={BANNER_IMAGES.tools}
              categoryStrip={
                <CompactCategoryStrip
                  tabs={toolCategoryTabs}
                  activeId={selectedToolGroup}
                  ariaLabel="筛选公共工具分类"
                  onSelect={handleSelectToolGroup}
                />
              }
              contentKey={`${selectedToolGroup}-${toolSlice.page}`}
              page={toolSlice.page}
              totalPages={toolSlice.totalPages}
              onPageChange={toolTimer.setManualPage}
              prevLabel="上一组公共工具"
              nextLabel="下一组公共工具"
              viewAllHref="/scenes#public-tools"
              viewAllLabel="查看全部工具"
              preventSnippet
              intervalMs={TOOL_AUTO_ADVANCE_MS}
              progressCycleKey={toolTimer.cycleKey}
              showProgress={toolTimer.isAutoPlayEnabled}
              isActivelyRunning={toolTimer.isActivelyRunning}
              isUserPaused={toolTimer.isUserPaused}
              showPauseToggle={toolTotalPages > 1 && !reducedMotion}
              onTogglePause={toolTimer.toggleUserPaused}
              pauseLabel="暂停自动切换公共工具"
              resumeLabel="继续自动切换公共工具"
              progressTestId="tools-auto-progress"
              onMouseEnter={toolTimer.handleMouseEnter}
              onMouseLeave={toolTimer.handleMouseLeave}
              onFocusCapture={toolTimer.handleFocusCapture}
              onBlurCapture={toolTimer.handleBlurCapture}
              onTouchStart={toolTimer.handleTouchStart}
            >
              {toolSlice.items.map((tool) => (
                <PublicToolRow key={`${tool.label}-${tool.href}`} tool={tool} />
              ))}
            </PaginatedResourceCard>
          </div>

          <div className={`overflow-hidden rounded-xl ${uiSurfaces.panel}`}>
            <div className="grid grid-cols-1 items-stretch border-b border-[var(--brand-color-hairline)] sm:grid-cols-[248px_1fr]">
              <DualLightingBanner
                daySrc={BANNER_IMAGES.support.day}
                nightSrc={BANNER_IMAGES.support.night}
                alt={BANNER_IMAGES.support.alt}
                sizes="(min-width: 640px) 248px, 100vw"
                className="aspect-[2.92/1] w-full border-b border-[var(--brand-color-hairline)] sm:aspect-auto sm:h-full sm:min-h-[96px] sm:border-b-0 sm:border-r"
              />
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2.5">
                    <h3
                      className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
                    >
                      技术支持
                    </h3>
                    <span className={`text-[length:var(--type-meta)] font-normal tabular-nums ${uiSurfaces.mutedText}`}>
                      {SUPPORT_ITEMS.length} 项站内在线工具
                    </span>
                  </div>
                  <p className={`mt-1 text-[length:var(--type-card-body)] font-normal leading-[1.55] ${uiSurfaces.textSecondary}`}>
                    常用浓度换算、荧光光谱、缓冲液配方与 CD 分子查询，打开即用。
                  </p>
                </div>
                <Link
                  href="/support"
                  className={`group/cta inline-flex min-h-[44px] flex-shrink-0 items-center gap-1.5 text-[length:var(--type-card-button)] font-medium transition-colors sm:min-h-[32px] ${interactiveText} ${uiSurfaces.focusRing}`}
                >
                  <span>进入支持中心</span>
                  <ArrowRight
                    size={13}
                    aria-hidden="true"
                    className="motion-safe:transition-transform motion-safe:group-hover/cta:translate-x-0.5"
                  />
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-1 divide-y divide-[var(--brand-color-hairline)] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
              {SUPPORT_ITEMS.map((item) => (
                <SupportStripCard key={item.href} item={item} />
              ))}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
