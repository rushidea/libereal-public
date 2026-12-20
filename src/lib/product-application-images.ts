import { normalizeApplicationToken, splitApplicationValues } from '@/lib/product-facet-profiles';
import { isValidProductImageUrl } from '@/lib/productImage';
import type { ProductImageItem } from '@/types/Product';

export const MAX_PRODUCT_IMAGES = 50;
export const MAX_PRODUCT_IMAGE_CAPTION_LENGTH = 1000;

export const APPLICATION_FALLBACK_FAMILIES: Readonly<Partial<Record<string, readonly string[]>>> = {
  WB: ['Simple Western'],
  'Simple Western': ['WB'],
  'IHC-P': ['IHC', 'mIHC', 'IHC-Fr'],
  'IHC-Fr': ['IHC', 'IHC-P', 'mIHC'],
  IHC: ['IHC-P', 'IHC-Fr', 'mIHC'],
  mIHC: ['IHC-P', 'IHC', 'IHC-Fr'],
  ChIP: ['ChIP-seq', 'CUT&RUN', 'CUT&Tag'],
  'ChIP-seq': ['ChIP', 'CUT&RUN', 'CUT&Tag'],
  'CUT&RUN': ['ChIP', 'CUT&Tag', 'ChIP-seq'],
  'CUT&Tag': ['ChIP', 'CUT&RUN', 'ChIP-seq'],
};

const SUBCATEGORY_APPLICATIONS = new Map<string, readonly string[]>([
  ['WB抗体', ['WB']],
  ['流式抗体', ['Flow Cytometry']],
  ['IHC和成像抗体', ['IHC-P', 'IHC', 'IF/ICC', 'IHC-Fr', 'mIHC']],
  ['ChIP和IP抗体', ['ChIP', 'IP']],
]);

// Keep catalog fragments joined by punctuation intact, and match longer application names first.
const APPLICATION_KEYWORDS = new RegExp(
  String.raw`(?<![\w-]|\w[./&])(?:流式|免疫荧光|石蜡|Flow(?:\s+Cytometry)?|FACS|Simple\s+Western|Western\s+Blot|WB` +
    String.raw`|IHC-P|IHC-Fr|mIHC|IHC|IF/ICC|ICC/IF|ICC|IF|ChIP-seq|ChIP|CUT&RUN|CUT&Tag|eCLIP|IP|ELISA|Dot\s+Blot` +
    String.raw`|Functional\s+Studies|Mass\s+Spectrometry|Peptide\s+Array|Single\s+Cell\s+Analysis)(?![\w-]|[./&]\w)`,
  'gi',
);

type ApplicationImageContext = {
  applications?: readonly string[];
  subcategory?: string;
  keyword?: string;
};

type ApplicationImageResult = {
  displayImageUrl?: string;
  displayImageApplication: string | null;
  matched: 'exact' | 'family' | 'fallback' | 'default' | 'none';
};

function getApplicationFallbacks(application: string): readonly string[] {
  return Object.hasOwn(APPLICATION_FALLBACK_FAMILIES, application)
    ? APPLICATION_FALLBACK_FAMILIES[application] ?? []
    : [];
}

function selectMatchingApplication(available: readonly (string | null)[], requested: readonly string[]) {
  const exact = requested.find((application) => available.includes(application));
  if (exact) return { application: exact, matched: 'exact' as const };

  const family = requested.flatMap(getApplicationFallbacks).find((application) => available.includes(application));
  return family ? { application: family, matched: 'family' as const } : null;
}

export function selectInitialGalleryApplication(available: readonly string[], initialApplication?: string | null): string | null {
  const initial = typeof initialApplication === 'string' ? normalizeApplicationToken(initialApplication) : null;
  return initial ? selectMatchingApplication(available, [initial])?.application ?? null : null;
}

export function deriveApplicationImageContext({ applications, subcategory, keyword }: ApplicationImageContext): string[] {
  const explicit = splitApplicationValues(applications);
  if (explicit.length) return explicit;

  const fromSubcategory = subcategory && SUBCATEGORY_APPLICATIONS.get(subcategory);
  if (fromSubcategory) return [...fromSubcategory];

  const matches = keyword?.normalize('NFKC').match(APPLICATION_KEYWORDS) ?? [];
  return splitApplicationValues(matches.map((token) => {
    if (token === '流式' || token.toLowerCase() === 'flow') return 'Flow Cytometry';
    if (token === '免疫荧光') return 'IF/ICC';
    if (token === '石蜡') return 'IHC-P';
    return token;
  }));
}

export function isSameApplicationOrFamily(imageApp: string | null | undefined, targetApp: string): boolean {
  const image = imageApp && normalizeApplicationToken(imageApp);
  const target = normalizeApplicationToken(targetApp);
  return Boolean(image && target && (image === target || getApplicationFallbacks(target).includes(image)));
}

export function selectCatalogDetailApplication(
  activeApplication?: string | readonly string[],
  displayImageApplication?: string | null,
): string | undefined {
  const candidates = typeof activeApplication === 'string' ? [activeApplication] : activeApplication;
  const actual = displayImageApplication?.trim();
  return actual && candidates?.some((requested) => isSameApplicationOrFamily(actual, requested))
    ? actual
    : candidates?.[0];
}

const JCR_RENDITION_SUFFIX_RE = /\/_jcr_content\/renditions(?:\/.*)?$/i;

export function canonicalProductImageAssetKey(url: string): string {
  const clean = url.trim().split('?')[0]?.split('#')[0] ?? '';
  return clean.replace(JCR_RENDITION_SUFFIX_RE, '');
}

export function isProductImageRenditionUrl(url: string): boolean {
  const clean = url.trim().split('?')[0]?.split('#')[0] ?? '';
  return JCR_RENDITION_SUFFIX_RE.test(clean);
}

export function resolveProductImageForContext(
  product: { imageUrl?: string | null; images?: readonly ProductImageItem[] },
  context: ApplicationImageContext,
): ApplicationImageResult {
  const applications = deriveApplicationImageContext(context);
  const images = (product.images ?? [])
    .filter(({ url }) => isValidProductImageUrl(url))
    .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))
    .map((image) => ({ ...image, application: normalizeApplicationToken(image.application ?? '') }));

  const match = selectMatchingApplication(images.map(({ application }) => application), applications);
  if (match) {
    const { application, matched } = match;
    const image = images.find((item) => item.application === application && item.kind !== 'packshot')
      ?? images.find((item) => item.application === application);
    if (image) return { displayImageUrl: image.url, displayImageApplication: application, matched };
  }

  const displayImageUrl = isValidProductImageUrl(product.imageUrl) ? product.imageUrl : images[0]?.url;
  if (!displayImageUrl) return { displayImageApplication: null, matched: 'none' };

  const displayImageKey = canonicalProductImageAssetKey(displayImageUrl);
  const displayImageApplication = images.find(({ url, application }) => (
    application && canonicalProductImageAssetKey(url) === displayImageKey
  ))?.application ?? null;
  return { displayImageUrl, displayImageApplication, matched: applications.length ? 'fallback' : 'default' };
}

export function formatApplicationImageBadgeLabel(application: string): string {
  const canonical = normalizeApplicationToken(application) ?? application;
  switch (canonical) {
    case 'Flow Cytometry': return '流式';
    case 'Functional Studies': return '功能实验';
    case 'Mass Spectrometry': return '质谱';
    case 'Peptide Array': return '肽芯片';
    case 'Single Cell Analysis': return '单细胞分析';
    default: return canonical;
  }
}
