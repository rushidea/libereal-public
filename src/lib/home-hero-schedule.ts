export type HeroReadiness = 'ready' | 'planned';

export type HeroVisualStyle = 'still-life' | 'lab-scene';

export type HeroKeywordLink = {
  label: string;
  href: string;
};

export type HeroSecondaryAction = {
  label: string;
  href: string;
};

export type HeroSpotlightConfig = {
  eyebrow: string;
  heading: string;
  headingBreak?: boolean;
  description: string;
  cta: string;
  image: string;
  darkImage?: string;
  alt: string;
  contain?: boolean;
  objectPosition?: 'center' | 'right';
  promoteToMainHero?: boolean;
};

export type HeroVendorOffer = {
  id: string;
  brand: string;
  shortTitle?: string;
  benefitLine: string;
  href: string;
  startsAt: string;
  endsAt: string;
  ready: boolean;
  priority: number;
  tags?: readonly string[];
  spotlight?: HeroSpotlightConfig;
};

export type HeroSeasonTheme = {
  id: string;
  startsAt: string;
  endsAt: string;
  status: HeroReadiness;
  visualStyle: HeroVisualStyle;
  milestoneNote: string;
  eyebrow: string;
  brandPrefix?: string;
  heading: string;
  headingAccent?: string;
  headingBreak?: boolean;
  description: string;
  cta: string;
  href: string;
  secondaryCta?: HeroSecondaryAction;
  keywords: readonly HeroKeywordLink[];
  preferredOfferIds: readonly string[];
  plannedVendorsNote?: string;
  image: string;
  darkImage?: string;
  alt: string;
  contain?: boolean;
  objectPosition?: 'center' | 'right';
};

export type HomeHeroScheduleConfig = {
  fallbackSeasonId: string;
  maxFeaturedOffers?: number;
  seasons: readonly HeroSeasonTheme[];
  vendorOffers: readonly HeroVendorOffer[];
};

export type ResolvedHomeHero = {
  mode: 'theme' | 'vendor-spotlight';
  activeId: string;
  eyebrow: string;
  brandPrefix?: string;
  heading: string;
  headingAccent?: string;
  headingBreak?: boolean;
  description: string;
  cta: string;
  href: string;
  secondaryCta?: HeroSecondaryAction;
  keywords: readonly HeroKeywordLink[];
  image: string;
  darkImage?: string;
  alt: string;
  contain?: boolean;
  objectPosition?: 'center' | 'right';
  featuredOffers: readonly HeroVendorOffer[];
};

export type LegacyHomePromotionCampaign = {
  brand: string;
  eyebrow: string;
  heading: string;
  headingBreak?: boolean;
  tabTitle?: string;
  tabLabel: string;
  description: string;
  cta: string;
  href: string;
  image: string;
  darkImage?: string;
  alt: string;
  contain?: boolean;
  carouselImage?: string;
  carouselAlt?: string;
};

const PUNCTUATION_AND_SPACE_RE = /[\s\p{P}\p{S}]+/gu;

export function countHeadlineCoreChars(text: string): number {
  return Array.from(text.replace(PUNCTUATION_AND_SPACE_RE, '')).length;
}

export function toEpochMs(value: Date | string | number): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  return Date.parse(value);
}

export function isWithinWindow(nowMs: number, startsAt: string, endsAt: string): boolean {
  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !Number.isFinite(nowMs)) {
    return false;
  }
  return startMs <= nowMs && nowMs <= endMs;
}

function selectActiveSeason(
  seasons: readonly HeroSeasonTheme[],
  fallbackSeasonId: string,
  nowMs: number,
): HeroSeasonTheme {
  const readySeasons = seasons.filter((season) => season.status === 'ready');
  const exactMatch = readySeasons.find((season) =>
    isWithinWindow(nowMs, season.startsAt, season.endsAt),
  );
  if (exactMatch) return exactMatch;

  const mostRecentStarted = [...readySeasons]
    .filter((season) => {
      const startMs = Date.parse(season.startsAt);
      return Number.isFinite(startMs) && startMs <= nowMs;
    })
    .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt))[0];
  if (mostRecentStarted) return mostRecentStarted;

  const explicitFallback = readySeasons.find((season) => season.id === fallbackSeasonId)
    ?? seasons.find((season) => season.id === fallbackSeasonId);
  if (explicitFallback) return explicitFallback;

  return readySeasons[0] ?? seasons[0];
}

function selectFeaturedOffers(
  liveOffers: readonly HeroVendorOffer[],
  preferredOfferIds: readonly string[],
  maxCount: number,
  excludeOfferId?: string,
): HeroVendorOffer[] {
  if (maxCount <= 0) return [];
  const pool = excludeOfferId
    ? liveOffers.filter((offer) => offer.id !== excludeOfferId)
    : [...liveOffers];
  const byId = new Map(pool.map((offer) => [offer.id, offer]));
  const picked: HeroVendorOffer[] = [];
  const seen = new Set<string>();

  for (const preferredId of preferredOfferIds) {
    if (picked.length >= maxCount) break;
    const found = byId.get(preferredId);
    if (found && !seen.has(found.id)) {
      picked.push(found);
      seen.add(found.id);
    }
  }

  if (picked.length < maxCount) {
    const remaining = pool
      .filter((offer) => !seen.has(offer.id))
      .sort((a, b) => b.priority - a.priority);
    for (const offer of remaining) {
      if (picked.length >= maxCount) break;
      picked.push(offer);
      seen.add(offer.id);
    }
  }

  return picked;
}

function seasonToResolvedHero(
  season: HeroSeasonTheme,
  featuredOffers: readonly HeroVendorOffer[],
): ResolvedHomeHero {
  return {
    mode: 'theme',
    activeId: season.id,
    eyebrow: season.eyebrow,
    brandPrefix: season.brandPrefix,
    heading: season.heading,
    headingAccent: season.headingAccent,
    headingBreak: season.headingBreak,
    description: season.description,
    cta: season.cta,
    href: season.href,
    secondaryCta: season.secondaryCta,
    keywords: season.keywords,
    image: season.image,
    darkImage: season.darkImage,
    alt: season.alt,
    contain: season.contain,
    objectPosition: season.objectPosition,
    featuredOffers,
  };
}

function offerSpotlightToResolvedHero(
  offer: HeroVendorOffer,
  spotlight: HeroSpotlightConfig,
  keywords: readonly HeroKeywordLink[],
  featuredOffers: readonly HeroVendorOffer[],
): ResolvedHomeHero {
  return {
    mode: 'vendor-spotlight',
    activeId: offer.id,
    eyebrow: spotlight.eyebrow,
    brandPrefix: offer.brand,
    heading: spotlight.heading,
    headingBreak: spotlight.headingBreak,
    description: spotlight.description,
    cta: spotlight.cta,
    href: offer.href,
    secondaryCta: { label: '查看全部促销', href: '/promotions' },
    keywords,
    image: spotlight.image,
    darkImage: spotlight.darkImage,
    alt: spotlight.alt,
    contain: spotlight.contain,
    objectPosition: spotlight.objectPosition,
    featuredOffers,
  };
}

export function resolveActiveHomeHero(
  config: HomeHeroScheduleConfig,
  options?: {
    now?: Date | string | number;
    previewId?: string | null;
  },
): ResolvedHomeHero {
  const nowMs = options?.now !== undefined ? toEpochMs(options.now) : Date.now();
  const maxFeaturedOffers = config.maxFeaturedOffers ?? 4;
  const liveOffers = config.vendorOffers.filter(
    (offer) => offer.ready && isWithinWindow(nowMs, offer.startsAt, offer.endsAt),
  );

  const activeSeason = selectActiveSeason(config.seasons, config.fallbackSeasonId, nowMs);
  const previewId = options?.previewId?.trim();

  if (previewId) {
    const previewSeason = config.seasons.find((season) => season.id === previewId);
    if (previewSeason) {
      const featured = selectFeaturedOffers(
        liveOffers,
        previewSeason.preferredOfferIds,
        maxFeaturedOffers,
      );
      return seasonToResolvedHero(previewSeason, featured);
    }

    const previewOffer = config.vendorOffers.find((offer) => offer.id === previewId);
    if (previewOffer?.spotlight) {
      const featured = selectFeaturedOffers(
        liveOffers,
        activeSeason.preferredOfferIds,
        maxFeaturedOffers,
        previewOffer.id,
      );
      return offerSpotlightToResolvedHero(
        previewOffer,
        previewOffer.spotlight,
        activeSeason.keywords,
        featured,
      );
    }
  }

  const promotedVendor = [...liveOffers]
    .filter((offer) => offer.spotlight?.promoteToMainHero)
    .sort((a, b) => b.priority - a.priority)[0];

  if (promotedVendor?.spotlight) {
    const featured = selectFeaturedOffers(
      liveOffers,
      activeSeason.preferredOfferIds,
      maxFeaturedOffers,
      promotedVendor.id,
    );
    return offerSpotlightToResolvedHero(
      promotedVendor,
      promotedVendor.spotlight,
      activeSeason.keywords,
      featured,
    );
  }

  const featured = selectFeaturedOffers(
    liveOffers,
    activeSeason.preferredOfferIds,
    maxFeaturedOffers,
  );
  return seasonToResolvedHero(activeSeason, featured);
}

export function toLegacyPromotionCampaigns(
  config: HomeHeroScheduleConfig,
  now?: Date | string | number,
): LegacyHomePromotionCampaign[] {
  const nowMs = now !== undefined ? toEpochMs(now) : Date.now();
  const resolved = resolveActiveHomeHero(config, { now: nowMs });
  const liveWithSpotlight = config.vendorOffers
    .filter((offer) => offer.ready && offer.spotlight && isWithinWindow(nowMs, offer.startsAt, offer.endsAt))
    .sort((a, b) => b.priority - a.priority);

  if (liveWithSpotlight.length > 0) {
    return liveWithSpotlight.map((offer) => {
      const spot = offer.spotlight!;
      return {
        brand: offer.brand,
        eyebrow: spot.eyebrow,
        heading: spot.heading,
        headingBreak: spot.headingBreak,
        tabTitle: offer.shortTitle ? ` ${offer.shortTitle}` : undefined,
        tabLabel: offer.benefitLine,
        description: spot.description,
        cta: spot.cta,
        href: offer.href,
        image: spot.image,
        darkImage: spot.darkImage,
        alt: spot.alt,
        contain: spot.contain,
      };
    });
  }

  return [
    {
      brand: resolved.brandPrefix ?? resolved.eyebrow,
      eyebrow: resolved.eyebrow,
      heading: `${resolved.heading}${resolved.headingAccent ?? ''}`,
      headingBreak: true,
      tabLabel: resolved.description,
      description: resolved.description,
      cta: resolved.cta,
      href: resolved.href,
      image: resolved.image,
      darkImage: resolved.darkImage,
      alt: resolved.alt,
      contain: resolved.contain,
    },
  ];
}
