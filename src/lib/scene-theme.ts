import { uiSurfaces } from '@/lib/ui-surfaces';

export type SceneTheme = {
  pageBg: string;
  heroImage: string;
  heroIllustration?: string;
  heroOverlay: string;
  heroGlassPanel: string;
  heroGlassEyebrow: string;
  heroGlassTitle: string;
  heroGlassSummary: string;
  heroAsideBg: string;
  heroBorder: string;
  stepBadge: string;
  stepIcon: string;
  sectionIcon: string;
  softBg: string;
  softText: string;
  strongText: string;
  activeBorder: string;
  activeBg: string;
  hoverBorder: string;
  hoverBg: string;
  inputFocus: string;
  checkbox: string;
  primaryBtn: string;
  primaryBtnHover: string;
  tabActiveText: string;
  backLinkHover: string;
  cardHoverBorder: string;
  hintPanel: string;
  hintIcon: string;
  linkChip: string;
  linkChipHover: string;
};

export const sceneSurfaceClasses = {
  section:
    'rounded-brand-lg border border-[var(--surface-border)] bg-[var(--surface-panel)] shadow-[var(--shadow-panel)]',
  subPanel: 'rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)]',
  card: 'rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)]',
  input:
    'rounded-brand border border-[var(--input-border)] bg-[var(--surface-input)] text-[var(--brand-color-text)]',
  text: 'text-[var(--brand-color-text)]',
  mutedText: 'text-[var(--brand-color-text-secondary)]',
  focusRing:
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]',
} as const;

const baseSceneTheme: Omit<SceneTheme, 'heroImage' | 'heroIllustration'> = {
  pageBg: uiSurfaces.servicePage,
  heroOverlay:
    'bg-[color-mix(in_srgb,var(--surface-panel)_88%,transparent)] dark:bg-[color-mix(in_srgb,var(--surface-panel)_90%,transparent)]',
  heroGlassPanel:
    'border-white/25 bg-black/28 backdrop-blur-sm shadow-[0_8px_24px_rgba(0,0,0,0.18)]',
  heroGlassEyebrow: 'text-white/95 [text-shadow:0_1px_4px_rgba(0,0,0,0.45)]',
  heroGlassTitle: 'text-white [text-shadow:0_1px_8px_rgba(0,0,0,0.45)]',
  heroGlassSummary: 'text-white/90 [text-shadow:0_1px_6px_rgba(0,0,0,0.45)]',
  heroAsideBg: 'bg-[var(--surface-panel)]',
  heroBorder: 'border-[var(--surface-border)]',
  stepBadge: 'bg-[var(--surface-muted)] text-[var(--brand-color-text-interactive)]',
  stepIcon: 'text-[var(--brand-color-text-interactive)]',
  sectionIcon: 'text-[var(--brand-color-text-interactive)]',
  softBg: 'bg-[var(--surface-muted)]',
  softText: 'text-[var(--brand-color-text-interactive)]',
  strongText: 'text-[var(--brand-color-text)]',
  activeBorder: 'border-[var(--brand-color-primary-border)]',
  activeBg: 'bg-[var(--surface-active)]',
  hoverBorder: 'hover:border-[var(--brand-color-primary-border-hover)]',
  hoverBg: 'hover:bg-[var(--surface-hover)]',
  inputFocus:
    'focus:border-[var(--brand-color-primary-border-hover)] focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]',
  checkbox:
    'accent-[var(--brand-color-primary)] text-[var(--brand-color-primary)] focus-visible:ring-[var(--brand-color-focus-ring-readable)]',
  primaryBtn: 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]',
  primaryBtnHover: 'hover:bg-[var(--brand-color-primary-hover)]',
  tabActiveText: 'text-[var(--brand-color-text-interactive)]',
  backLinkHover: 'hover:text-[var(--brand-color-text-interactive-hover)]',
  cardHoverBorder: 'hover:border-[var(--brand-color-primary-border-hover)]',
  hintPanel: 'border-[var(--surface-border)] bg-[var(--surface-muted)]',
  hintIcon: 'text-[var(--brand-color-text-interactive)]',
  linkChip: 'text-[var(--brand-color-text-interactive)]',
  linkChipHover: 'hover:bg-[var(--surface-hover)]',
};

const sceneMediaBySlug: Record<string, { heroImage: string; heroIllustration?: string }> = {
  'western-blot': {
    heroImage: '/images/scenes/western-blot-hero.svg',
    heroIllustration: '/images/scenes/western-blot-hero-photo.webp',
  },
  elisa: {
    heroImage: '/images/scenes/elisa-hero.svg',
    heroIllustration: '/images/scenes/elisa-hero-photo.webp',
  },
  'elispot-fluorospot': {
    heroImage: '/images/protocols/categories/immunoassay.webp',
    heroIllustration: '/images/scenes/elispot-fluorospot-hero-photo.webp',
  },
  ihc: {
    heroImage: '/images/protocols/categories/cell-imaging.webp',
    heroIllustration: '/images/categories/subcategories/ihc-imaging-antibodies-v1.webp',
  },
  immunofluorescence: {
    heroImage: '/images/protocols/categories/cell-imaging.webp',
    heroIllustration: '/images/scenes/immunofluorescence-hero-photo.webp',
  },
  'magnetic-cell-separation': {
    heroImage: '/images/protocols/categories/magnetic-bead-sorting.webp',
    heroIllustration: '/images/scenes/magnetic-cell-separation-hero-photo-v2.webp',
  },
  'flow-cytometry': {
    heroImage: '/images/protocols/categories/cell-analysis.webp',
    heroIllustration: '/images/categories/subcategories/flow-cytometry-antibodies-v1.webp',
  },
  'single-cell-omics': {
    heroImage: '/images/protocols/categories/single-cell-analysis.webp',
    heroIllustration: '/images/scenes/single-cell-omics-hero-photo.webp',
  },
  'spatial-biology': {
    heroImage: '/images/protocols/categories/cell-imaging.webp',
    heroIllustration: '/images/scenes/spatial-biology-hero-photo.webp',
  },
  'organoid-3d-culture': {
    heroImage: '/images/protocols/categories/cell-culture.webp',
    heroIllustration: '/images/scenes/organoid-3d-culture-hero-photo.webp',
  },
  'crispr-gene-editing': {
    heroImage: '/images/protocols/categories/molecular-biology.webp',
    heroIllustration: '/images/scenes/crispr-gene-editing-hero-photo.webp',
  },
  'extracellular-vesicles': {
    heroImage: '/images/protocols/categories/cell-isolation.webp',
    heroIllustration: '/images/scenes/extracellular-vesicles-hero-photo.webp',
  },
  'proteomics-mass-spec': {
    heroImage: '/images/protocols/categories/protein-research.webp',
    heroIllustration: '/images/scenes/proteomics-mass-spec-hero-photo.webp',
  },
  'small-animal-imaging': {
    heroImage: '/images/protocols/categories/animal-model-organisms.webp',
    heroIllustration: '/images/scenes/small-animal-imaging-hero-photo.webp',
  },
  'molecular-biology': {
    heroImage: '/images/protocols/categories/molecular-biology.webp',
    heroIllustration: '/images/categories/molecular-biology-v3.webp',
  },
  'viral-delivery-lnp': {
    heroImage: '/images/protocols/categories/viral-delivery.webp',
    heroIllustration: '/images/scenes/viral-delivery-lnp-hero-photo.webp',
  },
  'protein-biophysics-tpd': {
    heroImage: '/images/protocols/categories/protein-research.webp',
    heroIllustration: '/images/scenes/protein-biophysics-tpd-hero-photo.webp',
  },
  'cell-metabolism-death': {
    heroImage: '/images/protocols/categories/cell-metabolism.webp',
    heroIllustration: '/images/scenes/cell-metabolism-death-hero-photo.webp',
  },
  'neuroscience-model-organisms': {
    heroImage: '/images/protocols/categories/animal-model-organisms.webp',
    heroIllustration: '/images/scenes/neuroscience-model-organisms-hero-photo.webp',
  },
  'plant-biology': {
    heroImage: '/images/protocols/categories/plant-biology.webp',
    heroIllustration: '/images/scenes/plant-biology-hero-photo.webp',
  },
};

export function getSceneTheme(slug: string): SceneTheme {
  const media = sceneMediaBySlug[slug] ?? sceneMediaBySlug['western-blot'];
  return {
    ...baseSceneTheme,
    ...media,
  };
}
