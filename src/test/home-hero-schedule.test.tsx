import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import HomeCampaignHero from '@/components/home/HomeCampaignHero';
import HomeFeaturedPromotions from '@/components/home/HomeFeaturedPromotions';
import { HOME_HERO_SCHEDULE } from '@/data/home-promotion-campaigns';
import {
  countHeadlineCoreChars,
  normalizeCampaignHref,
  resolveActiveHomeHero,
  type HomeHeroScheduleConfig,
} from '@/lib/home-hero-schedule';

afterEach(() => {
  cleanup();
});

const SYNTHETIC_SCHEDULE: HomeHeroScheduleConfig = {
  fallbackSeasonId: 'S01-synth-new-year',
  maxFeaturedOffers: 4,
  seasons: [
    {
      id: 'S01-synth-new-year',
      startsAt: '2026-12-28T00:00:00+08:00',
      endsAt: '2027-01-20T23:59:59+08:00',
      status: 'ready',
      visualStyle: 'still-life',
      milestoneNote: '元旦与预实验备货',
      eyebrow: '跨年备货',
      heading: '开年实验不用等。',
      description: '常用细胞培养与免疫试剂现货直发。',
      cta: '进入活动专区',
      href: '/promotions',
      secondaryCta: { label: '进入产品目录', href: '/products/catalog' },
      keywords: [
        { label: '细胞培养基', href: '/products/catalog?q=media' },
        { label: '胎牛血清', href: '/products/catalog?q=fbs' },
      ],
      preferredOfferIds: [
        'offer-expired-dec17',
        'offer-dec31',
        'offer-evergreen-a',
        'offer-evergreen-b',
      ],
      image: '/images/home/hero-workbench-day-v1.webp',
      darkImage: '/images/home/hero-workbench-night-v1.webp',
      alt: '合成测试主视觉',
    },
    {
      id: 'S02-synth-spring-festival',
      startsAt: '2027-01-21T00:00:00+08:00',
      endsAt: '2027-02-17T23:59:59+08:00',
      status: 'ready',
      visualStyle: 'still-life',
      milestoneNote: '春节冻存保种',
      eyebrow: '春节备货',
      heading: '冻存稳妥，年后见。',
      description: '赶在物流停发前备齐细胞保种与留守耗材。',
      cta: '查看春节备货',
      href: '/promotions/synth-c',
      primaryOfferIds: ['offer-evergreen-a'],
      keywords: [{ label: '冻存管', href: '/products/catalog?q=cryo' }],
      preferredOfferIds: [
        'offer-evergreen-a',
        'offer-evergreen-b',
        'offer-evergreen-e',
      ],
      image: '/images/home/hero-workbench-day-v1.webp',
      darkImage: '/images/home/hero-workbench-night-v1.webp',
      alt: '春节冻存合成主视觉',
    },
    {
      id: 'S03-synth-back-to-school',
      startsAt: '2027-02-18T00:00:00+08:00',
      endsAt: '2027-03-20T23:59:59+08:00',
      status: 'planned',
      visualStyle: 'lab-scene',
      milestoneNote: '春季开学季（待厂商政策就绪）',
      eyebrow: '春季开学季',
      heading: '科研生活，',
      headingAccent: '全搞定。',
      description: '新学期试剂、耗材与常用小仪器一站配齐。',
      cta: '查看开学专场',
      href: '/promotions',
      keywords: [{ label: '无菌吸头', href: '/products/catalog?q=tips' }],
      preferredOfferIds: ['offer-evergreen-a'],
      image: '/images/home/hero-workbench-day-v1.webp',
      darkImage: '/images/home/hero-workbench-night-v1.webp',
      alt: '春季开学合成主视觉',
    },
  ],
  vendorOffers: [
    {
      id: 'offer-expired-dec17',
      brand: 'SYNTH-BRAND-A',
      shortTitle: '年终买赠',
      benefitLine: '12 月 17 日已截止活动',
      href: '/promotions/synth-a',
      startsAt: '2026-10-16T00:00:00+08:00',
      endsAt: '2026-12-17T23:59:59+08:00',
      ready: true,
      priority: 100,
    },
    {
      id: 'offer-dec31',
      brand: 'SYNTH-BRAND-B',
      shortTitle: '年末特惠',
      benefitLine: '12 月 31 日截止活动',
      href: '/promotions/synth-b',
      startsAt: '2026-11-01T00:00:00+08:00',
      endsAt: '2026-12-31T23:59:59+08:00',
      ready: true,
      priority: 90,
    },
    {
      id: 'offer-evergreen-a',
      brand: 'SYNTH-BRAND-C',
      shortTitle: '联合专场',
      benefitLine: '常备耗材与试剂换购',
      href: '/promotions/synth-c',
      startsAt: '2026-01-01T00:00:00+08:00',
      endsAt: '2099-12-31T23:59:59.000Z',
      ready: true,
      priority: 80,
    },
    {
      id: 'offer-evergreen-b',
      brand: 'SYNTH-BRAND-D',
      shortTitle: '经典培养基',
      benefitLine: '本土现货与进口货号双选',
      href: '/promotions/synth-d',
      startsAt: '2026-01-01T00:00:00+08:00',
      endsAt: '2099-12-31T23:59:59.000Z',
      ready: true,
      priority: 70,
    },
    {
      id: 'offer-evergreen-e',
      brand: 'SYNTH-BRAND-E',
      shortTitle: '移液换购',
      benefitLine: '单道移液器随单换购耗材',
      href: '/promotions/synth-e',
      startsAt: '2026-01-01T00:00:00+08:00',
      endsAt: '2099-12-31T23:59:59.000Z',
      ready: true,
      priority: 60,
    },
    {
      id: 'offer-unready-2027',
      brand: 'SYNTH-BRAND-FUTURE',
      shortTitle: '待定春季促',
      benefitLine: '尚未确认政策不得上线',
      href: '/promotions/synth-future',
      startsAt: '2026-12-01T00:00:00+08:00',
      endsAt: '2027-06-30T23:59:59+08:00',
      ready: false,
      priority: 999,
    },
  ],
};

describe('home-hero-schedule resolver', () => {
  it('filters out expired and unready vendor offers while backfilling from live offers', () => {
    const dec28 = resolveActiveHomeHero(SYNTHETIC_SCHEDULE, {
      now: '2026-12-28T10:00:00+08:00',
    });
    expect(dec28.mode).toBe('theme');
    expect(dec28.activeId).toBe('S01-synth-new-year');
    expect(dec28.featuredOffers.map((item) => item.id)).toEqual([
      'offer-dec31',
      'offer-evergreen-a',
      'offer-evergreen-b',
      'offer-evergreen-e',
    ]);

    const jan01 = resolveActiveHomeHero(SYNTHETIC_SCHEDULE, {
      now: '2027-01-01T00:00:05+08:00',
    });
    expect(jan01.featuredOffers.map((item) => item.id)).toEqual([
      'offer-evergreen-a',
      'offer-evergreen-b',
      'offer-evergreen-e',
    ]);
  });

  it('deduplicates secondary promotions so the hero campaign never repeats below', () => {
    const jan25 = resolveActiveHomeHero(SYNTHETIC_SCHEDULE, {
      now: '2027-01-25T10:00:00+08:00',
    });
    expect(jan25.activeId).toBe('S02-synth-spring-festival');
    expect(jan25.href).toBe('/promotions/synth-c');
    expect(jan25.featuredOffers.map((item) => item.id)).toEqual([
      'offer-evergreen-b',
      'offer-evergreen-e',
    ]);
    for (const offer of jan25.featuredOffers) {
      expect(normalizeCampaignHref(offer.href)).not.toBe(
        normalizeCampaignHref(jan25.href),
      );
    }
  });

  it('does not auto-activate planned seasons until marked ready, falling back cleanly without blank gaps', () => {
    const feb25 = resolveActiveHomeHero(SYNTHETIC_SCHEDULE, {
      now: '2027-02-25T09:00:00+08:00',
    });
    expect(feb25.activeId).toBe('S02-synth-spring-festival');

    const previewed = resolveActiveHomeHero(SYNTHETIC_SCHEDULE, {
      now: '2026-12-28T10:00:00+08:00',
      previewId: 'S03-synth-back-to-school',
    });
    expect(previewed.activeId).toBe('S03-synth-back-to-school');
    expect(previewed.heading).toBe('科研生活，');
    expect(previewed.headingAccent).toBe('全搞定。');
  });

  it('supports S-tier vendor spotlight takeover during active window and deduplicates it from secondary zone', () => {
    const withTakeover: HomeHeroScheduleConfig = {
      ...SYNTHETIC_SCHEDULE,
      vendorOffers: [
        ...SYNTHETIC_SCHEDULE.vendorOffers,
        {
          id: 'offer-tier-s-takeover',
          brand: 'SYNTH-TIER-S',
          shortTitle: '年度包场',
          benefitLine: '全线买二赠一',
          href: '/promotions/synth-tier-s',
          startsAt: '2027-01-05T00:00:00+08:00',
          endsAt: '2027-01-12T23:59:59+08:00',
          ready: true,
          priority: 200,
          spotlight: {
            eyebrow: '年度专场 · 1 月 12 日截止',
            heading: ' 全线试剂买二赠一',
            description: '覆盖 WB、IF、IHC 与流式常用目录货号。',
            cta: '查看买二赠一专场',
            image: '/images/home/hero-workbench-day-v1.webp',
            darkImage: '/images/home/hero-workbench-night-v1.webp',
            alt: '年度包场测试图',
            promoteToMainHero: true,
          },
        },
      ],
    };

    const duringTakeover = resolveActiveHomeHero(withTakeover, {
      now: '2027-01-08T12:00:00+08:00',
    });
    expect(duringTakeover.mode).toBe('vendor-spotlight');
    expect(duringTakeover.brandPrefix).toBe('SYNTH-TIER-S');
    expect(
      duringTakeover.featuredOffers.some((o) => o.id === 'offer-tier-s-takeover'),
    ).toBe(false);

    const afterTakeover = resolveActiveHomeHero(withTakeover, {
      now: '2027-01-13T00:01:00+08:00',
    });
    expect(afterTakeover.mode).toBe('theme');
    expect(afterTakeover.activeId).toBe('S01-synth-new-year');
  });

  it('deduplicates same-brand evergreen offers when a vendor-spotlight takes over Block 1', () => {
    const withSameBrandTakeover: HomeHeroScheduleConfig = {
      ...SYNTHETIC_SCHEDULE,
      vendorOffers: [
        ...SYNTHETIC_SCHEDULE.vendorOffers,
        {
          id: 'offer-brand-c-flash',
          brand: '  synth-brand-c ',
          shortTitle: '限时包场',
          benefitLine: '同品牌限时大促',
          href: '/promotions/synth-c-flash',
          startsAt: '2027-01-05T00:00:00+08:00',
          endsAt: '2027-01-12T23:59:59+08:00',
          ready: true,
          priority: 200,
          spotlight: {
            eyebrow: '限时专场 · 1 月 12 日截止',
            heading: '全线试剂特惠',
            headingBreak: true,
            description: '覆盖常用试剂与耗材。',
            cta: '查看限时专场',
            image: '/images/home/hero-workbench-day-v1.webp',
            darkImage: '/images/home/hero-workbench-night-v1.webp',
            alt: '同品牌包场测试图',
            promoteToMainHero: true,
          },
        },
      ],
    };

    const resolved = resolveActiveHomeHero(withSameBrandTakeover, {
      now: '2027-01-08T12:00:00+08:00',
    });
    expect(resolved.mode).toBe('vendor-spotlight');
    expect(resolved.activeId).toBe('offer-brand-c-flash');
    expect(
      resolved.featuredOffers.some((o) => o.id === 'offer-evergreen-a'),
    ).toBe(false);
    expect(
      resolved.featuredOffers.some((o) => o.id === 'offer-brand-c-flash'),
    ).toBe(false);

    const previewed = resolveActiveHomeHero(withSameBrandTakeover, {
      now: '2026-12-28T10:00:00+08:00',
      previewId: 'offer-brand-c-flash',
    });
    expect(previewed.mode).toBe('vendor-spotlight');
    expect(
      previewed.featuredOffers.some((o) => o.id === 'offer-evergreen-a'),
    ).toBe(false);
  });

  it('enforces concise headline and copy budgets on default Public schedule', () => {
    for (const season of HOME_HERO_SCHEDULE.seasons) {
      const coreChars = countHeadlineCoreChars(
        `${season.heading}${season.headingAccent ?? ''}`,
      );
      expect(coreChars).toBeGreaterThanOrEqual(5);
      expect(coreChars).toBeLessThanOrEqual(12);
      expect(Array.from(season.eyebrow).length).toBeLessThanOrEqual(8);
      expect(Array.from(season.description).length).toBeLessThanOrEqual(32);
      expect(season.description).not.toMatch(/共\s*\d+|当前显示\s*\d+|无需手动输码|购物车自动/);
    }
  });
});

describe('HomeCampaignHero & HomeFeaturedPromotions separation', () => {
  it('renders pure theme hero in Block 1 and non-overlapping vendor promotions in Block 2', () => {
    const { container } = render(
      <>
        <HomeCampaignHero
          schedule={SYNTHETIC_SCHEDULE}
          now="2027-01-25T10:00:00+08:00"
        />
        <HomeFeaturedPromotions
          schedule={SYNTHETIC_SCHEDULE}
          now="2027-01-25T10:00:00+08:00"
        />
      </>,
    );

    expect(
      screen.getByRole('heading', { name: '冻存稳妥，年后见。' }),
    ).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: '当期精选专场直达' })).toBeNull();

    const secondarySection = screen.getByRole('region', {
      name: '重点品牌专场',
    });
    expect(secondarySection.textContent).toContain('SYNTH-BRAND-D');
    expect(secondarySection.textContent).toContain('SYNTH-BRAND-E');
    expect(secondarySection.textContent).not.toContain('SYNTH-BRAND-C');

    const mediaWrapper = container.querySelector('.aspect-\\[16\\/9\\]');
    expect(mediaWrapper).not.toBeNull();
    expect(mediaWrapper?.className).toContain('sm:order-none');
    expect(mediaWrapper?.className).not.toMatch(/(?:sm|md|lg|xl):aspect-auto/);
    expect(container.innerHTML).not.toContain('dark:hidden');
    expect(container.innerHTML).not.toContain('hidden dark:block');
    expect(container.innerHTML).toContain('xl:block');
    expect(container.innerHTML).toContain('tabular-nums');
  });

  it('uses initialNowMs server snapshot on initial render for hydration consistency', () => {
    const preCutoffMs = Date.parse('2026-12-31T23:59:50+08:00');
    const postCutoffMs = Date.parse('2027-01-01T00:00:05+08:00');

    const { rerender } = render(
      <>
        <HomeCampaignHero
          schedule={SYNTHETIC_SCHEDULE}
          initialNowMs={preCutoffMs}
        />
        <HomeFeaturedPromotions
          schedule={SYNTHETIC_SCHEDULE}
          initialNowMs={preCutoffMs}
        />
      </>,
    );
    expect(
      screen.getByRole('heading', { name: '开年实验不用等。' }),
    ).toBeTruthy();

    // Using explicit `now` verifies snapshot deterministically ignores wall clock
    rerender(
      <>
        <HomeCampaignHero
          schedule={SYNTHETIC_SCHEDULE}
          now={postCutoffMs}
          initialNowMs={preCutoffMs}
        />
        <HomeFeaturedPromotions
          schedule={SYNTHETIC_SCHEDULE}
          now={postCutoffMs}
          initialNowMs={preCutoffMs}
        />
      </>,
    );
    const secondary = screen.getByRole('region', { name: '重点品牌专场' });
    expect(secondary.textContent).not.toContain('SYNTH-BRAND-B');
    expect(secondary.textContent).toContain('SYNTH-BRAND-C');
  });
});
