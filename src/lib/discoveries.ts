import type {
  DiscoveryCacheData,
  DiscoveryItem,
  DiscoveryJournalId,
} from '@/data/discoveries';
import { DISCOVERY_JOURNALS } from '@/data/discoveries';
import { translateToChinese } from '@/lib/translator';

const RSS_SOURCES: Partial<Record<DiscoveryJournalId, string>> = {
  jbr: 'http://www.jbr-pub.org.cn/rss/current.xml',
  cmi: 'https://www.nature.com/cmi.rss',
  kd: 'https://karger.com/rss/site_1000121/1000063.xml',
  er: 'https://rss.sciencedirect.com/publication/science/26661381',
  sm: 'https://onlinelibrary.wiley.com/feed/27511871/most-recent',
  bdr: 'https://rss.sciencedirect.com/publication/science/26931257',
  inm: 'https://onlinelibrary.wiley.com/feed/30672767/most-recent',
};

const PUBMED_JOURNAL_QUERIES: Partial<Record<DiscoveryJournalId, string>> = {
  jbr: '"J Biomed Res"[jour]',
  cjnm: '"Chinese Journal of Natural Medicines"[jour]',
  kd: '"Kidney Dis (Basel)"[jour] OR "Kidney Diseases"[jour]',
  sm: '"Smart Medicine"[jour] OR "Smart Med"[jour]',
  bdr: '"BioDesign Research"[jour] OR "Biodes Res"[jour]',
  smab: '"Syst Microbiol Biomanuf"[jour] OR 2662-7663[ISSN]',
  rmp: '"Radiat Med Prot"[jour] OR 2666-5557[ISSN]',
  cmi: '"Cell Mol Immunol"[jour]',
  jzusb: '"J Zhejiang Univ Sci B"[jour]',
  bdm: '"Biodes Manuf"[jour] OR "Bio-Design and Manufacturing"[jour]',
  eav: '"Eye Vis (Lond)"[jour] OR "Eye and Vision"[jour]',
  wjp: '"World J Pediatr"[jour]',
  phenomics: '"Phenomics"[jour]',
  lifemet: '"Life Metab"[jour] OR "Life Metabolism"[jour]',
  tn: '"Transl Neurodegener"[jour]',
  medx: '"Med-X"[jour] OR 2731-9377[ISSN]',
  jim: '"J Integr Med"[jour]',
};

const CROSSREF_SOURCES: Partial<Record<DiscoveryJournalId, { issn: string; sort: 'published' | 'created' }>> = {
  er: { issn: '2666-1381', sort: 'created' },
  sm: { issn: '2751-1871', sort: 'published' },
  bdr: { issn: '2693-1257', sort: 'created' },
  smab: { issn: '2662-7663', sort: 'published' },
  rmp: { issn: '2666-5557', sort: 'created' },
  inm: { issn: '3067-2775', sort: 'published' },
  cme: { issn: '3005-7086', sort: 'published' },
  bdm: { issn: '2522-8552', sort: 'published' },
  phenomics: { issn: '2730-5848', sort: 'published' },
  lifemet: { issn: '2755-0230', sort: 'published' },
  medx: { issn: '2731-9377', sort: 'published' },
};

const PER_JOURNAL_LIMIT = 8;
const MAX_TOTAL_DISCOVERIES = DISCOVERY_JOURNALS.length * PER_JOURNAL_LIMIT;
const PUBMED_MIN_INTERVAL_MS = 400;
const CROSSREF_MIN_INTERVAL_MS = 250;
const DOI_PATTERN = /^10\.\d{4,9}\/\S+$/i;

const CORRECTION_PATTERN = /^(?:author\s+|publisher\s+)?(?:correction|erratum|corrigendum)\b/i;

const CROSSREF_USER_AGENT = 'LIBEREAL discoveries/1.0 (https://libereal.cn; mailto:support@libereal.cn)';

type PubMedAuthor = { name?: string };
type PubMedArticleId = { idtype?: string; value?: string };
type PubMedSummary = {
  uid?: string;
  title?: string;
  authors?: PubMedAuthor[];
  pubtype?: string[];
  sortpubdate?: string;
  pubdate?: string;
  articleids?: PubMedArticleId[];
  volume?: string;
  issue?: string;
  pages?: string;
};

type CrossrefDateParts = { 'date-parts'?: number[][] };
export type CrossrefWork = {
  DOI?: string;
  URL?: string;
  title?: string[];
  abstract?: string;
  author?: Array<{ given?: string; family?: string; name?: string }>;
  type?: string;
  volume?: string;
  issue?: string;
  page?: string;
  published?: CrossrefDateParts;
  'published-online'?: CrossrefDateParts;
  'published-print'?: CrossrefDateParts;
  created?: CrossrefDateParts;
  issued?: CrossrefDateParts;
};

let pubmedQueue: Promise<void> = Promise.resolve();
let lastPubMedAt = 0;

let crossrefQueue: Promise<void> = Promise.resolve();
let lastCrossrefAt = 0;

function schedulePubMedRequest<T>(task: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    if (process.env.NODE_ENV !== 'test') {
      const waitMs = Math.max(0, lastPubMedAt + PUBMED_MIN_INTERVAL_MS - Date.now());
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      lastPubMedAt = Date.now();
    }
    return task();
  };

  const next = pubmedQueue.then(run, run);
  pubmedQueue = next.then(() => undefined, () => undefined);
  return next;
}

function scheduleCrossrefRequest<T>(task: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    if (process.env.NODE_ENV !== 'test') {
      const waitMs = Math.max(0, lastCrossrefAt + CROSSREF_MIN_INTERVAL_MS - Date.now());
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      lastCrossrefAt = Date.now();
    }
    return task();
  };

  const next = crossrefQueue.then(run, run);
  crossrefQueue = next.then(() => undefined, () => undefined);
  return next;
}

function journalMeta(id: DiscoveryJournalId) {
  return DISCOVERY_JOURNALS.find(journal => journal.id === id)!;
}

function decodeEntitiesOnce(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _;
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _;
    })
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}

const INLINE_TAG_NAMES = '(?:i|b|u|em|strong|sub|sup|italic|bold|span|font|small)';
const BLOCK_TAG_NAMES = '(?:p|br|div|sec|title|h[1-6]|li|ul|ol|tr|td|th|table|blockquote)';

function decodeXml(value: string): string {
  let text = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');

  for (let pass = 0; pass < 3; pass += 1) {
    const next = decodeEntitiesOnce(text);
    if (next === text) break;
    text = next;
  }

  return text
    // Strip malformed JBR-style `<tag<` / `</tag<` closing typos without touching inequalities like `P < 0.05`
    .replace(new RegExp(`<\\/?${INLINE_TAG_NAMES}\\b[^<>]*<`, 'gi'), '')
    .replace(new RegExp(`<\\/?${BLOCK_TAG_NAMES}\\b[^<>]*<`, 'gi'), ' ')
    // Strip standard HTML/XML tags (inline without adding spaces; block/other with space)
    .replace(new RegExp(`<\\/?${INLINE_TAG_NAMES}\\b(?:\\s[^<>]*)?\\/?>`, 'gi'), '')
    .replace(/<\/?[a-z][a-z0-9:_-]*(?:\s[^<>]*)?\/?>/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+([,.;:)])/g, '$1')
    .trim();
}

function tagValues(xml: string, tag: string): string[] {
  const escapedTag = tag.replace(':', '\\:');
  const pattern = new RegExp(`<${escapedTag}[^>]*>([\\s\\S]*?)<\\/${escapedTag}>`, 'gi');
  return Array.from(xml.matchAll(pattern), match => decodeXml(match[1])).filter(Boolean);
}

function firstTag(xml: string, ...tags: string[]): string {
  for (const tag of tags) {
    const value = tagValues(xml, tag)[0];
    if (value) return value;
  }
  return '';
}

function rawTagValues(xml: string, tag: string): string[] {
  const escapedTag = tag.replace(':', '\\:');
  const pattern = new RegExp(`<${escapedTag}[^>]*>([\\s\\S]*?)<\\/${escapedTag}>`, 'gi');
  return Array.from(xml.matchAll(pattern), match =>
    match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'),
  );
}

function normalizeDate(value: string): string {
  const exact = value.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  if (exact) return exact;
  const yearOnly = value.trim().match(/^(\d{4})$/)?.[1];
  if (yearOnly) return `${yearOnly}-01-01`;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}

function formatDateParts(parts?: number[]): string | null {
  if (!Array.isArray(parts) || parts.length === 0) return null;
  const [year, month, day] = parts;
  if (!Number.isInteger(year) || year < 1900) return null;
  if (Number.isInteger(month) && month >= 1 && month <= 12) {
    const mm = String(month).padStart(2, '0');
    if (Number.isInteger(day) && day >= 1 && day <= 31) {
      return `${year}-${mm}-${String(day).padStart(2, '0')}`;
    }
    return `${year}-${mm}-01`;
  }
  return `${year}-01-01`;
}

function crossrefDate(work: CrossrefWork): string {
  const candidates = [
    work.published?.['date-parts']?.[0],
    work['published-online']?.['date-parts']?.[0],
    work['published-print']?.['date-parts']?.[0],
    work.created?.['date-parts']?.[0],
    work.issued?.['date-parts']?.[0],
  ];

  for (const parts of candidates) {
    if (Array.isArray(parts) && parts.length >= 3) {
      const formatted = formatDateParts(parts);
      if (formatted) return formatted;
    }
  }
  for (const parts of candidates) {
    if (Array.isArray(parts) && parts.length >= 2) {
      const formatted = formatDateParts(parts);
      if (formatted) return formatted;
    }
  }
  for (const parts of candidates) {
    const formatted = formatDateParts(parts);
    if (formatted) return formatted;
  }
  return '';
}

function cleanAbstract(value: string): string | undefined {
  const cleaned = value
    .replace(/^Abstract\s*/i, '')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, 420);
}

function stableId(value: string): string {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash).toString(36);
}

export function extractJbrCoverUrl(html: string): string | null {
  const issueMatch = html.match(/"coverImgSrc"\s*:\s*"(journal\/article\/[^"]+\.(?:jpg|jpeg|png|webp))"/i);
  if (issueMatch?.[1]) {
    return `http://www.jbr-pub.org.cn/fileSWYXYJZZYWB/${issueMatch[1].replace(/^\/+/, '')}`;
  }

  const yearMatch = html.match(/"year"\s*:\s*"?(\d{4})"?/);
  const issueNumMatch = html.match(/"issue"\s*:\s*"?(\d{1,2})"?/);
  if (yearMatch?.[1] && issueNumMatch?.[1]) {
    return `http://www.jbr-pub.org.cn/catalog/cover/${yearMatch[1]}/${issueNumMatch[1]}`;
  }

  const fallbackMatch = html.match(/"coverImgSrc"\s*:\s*"(\/?fileSWYXYJZZYWB\/[^"]+\.(?:jpg|jpeg|png|webp))"/i);
  if (fallbackMatch?.[1]) {
    return `http://www.jbr-pub.org.cn/${fallbackMatch[1].replace(/^\/+/, '')}`;
  }

  return null;
}

export function inferDiscoveryArticleType(title: string, types: string[] = []): string {
  const combined = `${title} ${types.join(' ')}`;
  if (/review|meta-analysis/i.test(combined)) return '综述';
  if (/editorial|commentary|perspective/i.test(combined)) return '评论';
  if (/letter/i.test(combined)) return '短文';
  return '研究论文';
}

export function sortDiscoveries(items: DiscoveryItem[]): DiscoveryItem[] {
  return [...items].sort((left, right) => {
    const dateDiff = Date.parse(right.publishedAt) - Date.parse(left.publishedAt);
    if (Number.isFinite(dateDiff) && dateDiff !== 0) return dateDiff;
    return left.journalId.localeCompare(right.journalId);
  });
}

export function parseDiscoveryRss(
  xml: string,
  journalId: DiscoveryJournalId,
  limit = 12
): DiscoveryItem[] {
  const meta = journalMeta(journalId);
  const rows = Array.from(xml.matchAll(/<item(?:\s+[^>]*)?>([\s\S]*?)<\/item>/gi));
  const discoveries: DiscoveryItem[] = [];

  for (const row of rows) {
    const itemXml = row[1];
    const title = firstTag(itemXml, 'title', 'dc:title');
    if (!title || CORRECTION_PATTERN.test(title)) continue;

    const link = firstTag(itemXml, 'link', 'prism:url');
    const guid = firstTag(itemXml, 'guid').replace(/^doi:\s*/i, '');
    const rawDoi = firstTag(itemXml, 'prism:doi', 'dc:identifier').replace(/^doi:\s*/i, '');
    const doi = rawDoi || (DOI_PATTERN.test(guid) ? guid : '');

    const rawDescription = rawTagValues(itemXml, 'description')[0] ?? '';
    const description = firstTag(itemXml, 'description', 'content:encoded');
    const dcDescription = firstTag(itemXml, 'dc:description');

    let publishedAt = normalizeDate(firstTag(itemXml, 'dc:date', 'prism:publicationDate', 'pubDate'));
    if (!publishedAt && rawDescription) {
      const sdDate = rawDescription.match(/Publication date:\s*([^<\n]+)/i)?.[1]?.trim();
      if (sdDate) publishedAt = normalizeDate(sdDate);
    }
    if (!link || !publishedAt) continue;

    let authors = tagValues(itemXml, 'dc:creator').slice(0, 12);
    if (authors.length === 0 && rawDescription) {
      const sdAuthors = rawDescription.match(/Author\(s\):\s*([^<\n]+)/i)?.[1]?.trim();
      if (sdAuthors) {
        authors = sdAuthors.split(',').map((name) => decodeXml(name)).filter(Boolean).slice(0, 12);
      }
    }

    let volume = firstTag(itemXml, 'prism:volume') || undefined;
    let issue = firstTag(itemXml, 'prism:number') || undefined;
    const pages = firstTag(itemXml, 'prism:startingPage') || undefined;

    if (!volume && description) {
      volume = description.match(/\bVolume\s+(\d+)/i)?.[1];
    }
    if (!issue && description) {
      issue = description.match(/\bIssue\s+(\d+)/i)?.[1];
    }

    let summary: string | undefined;
    if (journalId === 'jbr' && description && description !== title) {
      summary = description.slice(0, 420);
    } else if (journalId === 'kd' && description && description !== title) {
      summary = cleanAbstract(description);
    } else if ((journalId === 'inm' || journalId === 'sm') && dcDescription && dcDescription !== title) {
      summary = cleanAbstract(dcDescription.replace(/\bABSTRACT\b/gi, ' ').replace(/\s+/g, ' ').trim());
    }

    discoveries.push({
      id: `${journalId}-${stableId(doi || link)}`,
      journalId,
      journal: meta.name,
      institution: meta.institution,
      city: meta.city,
      title,
      summary,
      authors,
      articleType: inferDiscoveryArticleType(title),
      publishedAt,
      doi: doi || undefined,
      url: doi ? `https://doi.org/${doi}` : link,
      volume,
      issue,
      pages,
    });

    if (discoveries.length >= limit) break;
  }

  return discoveries;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 8000,
  userAgent = 'LIBEREAL discoveries/1.0 (https://libereal.cn)',
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': userAgent },
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRssDiscoveries(
  journalId: DiscoveryJournalId,
  limit = PER_JOURNAL_LIMIT,
): Promise<DiscoveryItem[]> {
  const rssUrl = RSS_SOURCES[journalId];
  if (!rssUrl) throw new Error(`${journalId} has no RSS source`);
  const response = await fetchWithTimeout(rssUrl, 12000);
  if (!response.ok) throw new Error(`${journalId} RSS returned ${response.status}`);
  return parseDiscoveryRss(await response.text(), journalId, limit);
}

function pubMedDate(summary: PubMedSummary): string {
  const sortable = summary.sortpubdate?.slice(0, 10).replaceAll('/', '-');
  if (sortable && /^\d{4}-\d{2}-\d{2}$/.test(sortable)) return sortable;
  const yearMonth = summary.pubdate?.match(/(\d{4})\s+([A-Za-z]{3})/);
  if (!yearMonth) return '';
  const parsed = new Date(`${yearMonth[2]} 1, ${yearMonth[1]}`);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

export function mapPubMedSummary(
  summary: PubMedSummary,
  journalId: DiscoveryJournalId = 'cjnm',
): DiscoveryItem | null {
  const meta = journalMeta(journalId);
  const title = decodeXml(summary.title ?? '').replace(/\.$/, '');
  const publishedAt = pubMedDate(summary);
  if (!summary.uid || !title || !publishedAt || CORRECTION_PATTERN.test(title)) return null;
  const doi = summary.articleids?.find(identifier => identifier.idtype === 'doi')?.value;

  return {
    id: `${journalId}-${summary.uid}`,
    journalId,
    journal: meta.name,
    institution: meta.institution,
    city: meta.city,
    title,
    authors: (summary.authors ?? []).map(author => author.name ?? '').filter(Boolean).slice(0, 12),
    articleType: inferDiscoveryArticleType(title, summary.pubtype),
    publishedAt,
    doi,
    url: doi ? `https://doi.org/${doi}` : `https://pubmed.ncbi.nlm.nih.gov/${summary.uid}/`,
    volume: summary.volume || undefined,
    issue: summary.issue || undefined,
    pages: summary.pages || undefined,
  };
}

async function fetchPubMedDiscoveries(
  journalId: DiscoveryJournalId,
  limit = PER_JOURNAL_LIMIT,
): Promise<DiscoveryItem[]> {
  const query = PUBMED_JOURNAL_QUERIES[journalId];
  if (!query) throw new Error(`${journalId} has no PubMed query`);
  const searchUrl =
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(query)}&retmode=json&retmax=${limit}&sort=pub+date`;
  const searchResponse = await schedulePubMedRequest(() => fetchWithTimeout(searchUrl, 12000));
  if (!searchResponse.ok) throw new Error(`${journalId} PubMed search returned ${searchResponse.status}`);
  const search = await searchResponse.json() as { esearchresult?: { idlist?: string[] } };
  const ids = search.esearchresult?.idlist ?? [];
  if (ids.length === 0) return [];

  const summaryUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${ids.join(',')}&retmode=json`;
  const summaryResponse = await schedulePubMedRequest(() => fetchWithTimeout(summaryUrl, 12000));
  if (!summaryResponse.ok) throw new Error(`${journalId} PubMed summary returned ${summaryResponse.status}`);
  const payload = await summaryResponse.json() as {
    result?: Record<string, PubMedSummary | string[]> & { uids?: string[] };
  };
  return ids
    .map(id => mapPubMedSummary(payload.result?.[id] as PubMedSummary, journalId))
    .filter((item): item is DiscoveryItem => item !== null);
}

export function mapCrossrefWork(
  work: CrossrefWork,
  journalId: DiscoveryJournalId,
): DiscoveryItem | null {
  const meta = journalMeta(journalId);
  const title = decodeXml(work.title?.[0] ?? '').replace(/\.$/, '');
  if (!title || CORRECTION_PATTERN.test(title)) return null;

  const publishedAt = crossrefDate(work);
  if (!publishedAt) return null;

  const doi = work.DOI?.trim() || undefined;
  const url = doi ? `https://doi.org/${doi}` : (work.URL?.trim() || '');
  if (!url) return null;

  const summary = work.abstract ? cleanAbstract(decodeXml(work.abstract)) : undefined;
  const authors = (work.author ?? [])
    .map((author) => {
      if (author.family && author.given) return `${author.family} ${author.given}`.trim();
      return (author.family || author.name || author.given || '').trim();
    })
    .filter(Boolean)
    .slice(0, 12);

  return {
    id: `${journalId}-${stableId(doi || url)}`,
    journalId,
    journal: meta.name,
    institution: meta.institution,
    city: meta.city,
    title,
    summary,
    authors,
    articleType: inferDiscoveryArticleType(title, work.type ? [work.type] : []),
    publishedAt,
    doi,
    url,
    volume: work.volume || undefined,
    issue: work.issue || undefined,
    pages: work.page || undefined,
  };
}

async function fetchCrossrefDiscoveries(
  journalId: DiscoveryJournalId,
  limit = PER_JOURNAL_LIMIT,
): Promise<DiscoveryItem[]> {
  const config = CROSSREF_SOURCES[journalId];
  if (!config) throw new Error(`${journalId} has no Crossref source`);
  const url =
    `https://api.crossref.org/journals/${encodeURIComponent(config.issn)}/works?rows=${limit * 2}&sort=${config.sort}&order=desc`;
  const response = await scheduleCrossrefRequest(() =>
    fetchWithTimeout(url, 15000, CROSSREF_USER_AGENT),
  );
  if (!response.ok) throw new Error(`${journalId} Crossref returned ${response.status}`);
  const payload = await response.json() as { message?: { items?: CrossrefWork[] } };
  const works = payload.message?.items ?? [];
  const seen = new Set<string>();
  const collected: DiscoveryItem[] = [];

  for (const work of works) {
    const item = mapCrossrefWork(work, journalId);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    collected.push(item);
    if (collected.length >= limit) break;
  }

  return collected;
}

async function fetchWithFallback(
  journalId: DiscoveryJournalId,
  providers: Array<() => Promise<DiscoveryItem[]>>,
): Promise<DiscoveryItem[]> {
  let lastError: unknown = new Error(`${journalId} has no configured provider`);
  for (let index = 0; index < providers.length; index += 1) {
    try {
      const items = await providers[index]();
      if (items.length > 0) return items;
      lastError = new Error(`${journalId} provider ${index + 1} returned 0 items`);
      if (index < providers.length - 1) {
        console.warn(`[Discoveries] ${journalId} provider ${index + 1} returned 0 items, trying fallback`);
      }
    } catch (error) {
      lastError = error;
      if (index < providers.length - 1) {
        console.warn(`[Discoveries] ${journalId} provider ${index + 1} failed, trying fallback`, error);
      }
    }
  }
  throw lastError;
}

function fetchJournalDiscoveries(
  journalId: DiscoveryJournalId,
  limit = PER_JOURNAL_LIMIT,
): Promise<DiscoveryItem[]> {
  switch (journalId) {
    case 'jbr':
      return fetchWithFallback(journalId, [
        () => fetchRssDiscoveries(journalId, limit),
        () => fetchPubMedDiscoveries(journalId, limit),
      ]);
    case 'cjnm':
      return fetchPubMedDiscoveries(journalId, limit);
    case 'kd':
      return fetchWithFallback(journalId, [
        () => fetchRssDiscoveries(journalId, limit),
        () => fetchPubMedDiscoveries(journalId, limit),
      ]);
    case 'er':
      return fetchWithFallback(journalId, [
        () => fetchCrossrefDiscoveries(journalId, limit),
        () => fetchRssDiscoveries(journalId, limit),
      ]);
    case 'sm':
      return fetchWithFallback(journalId, [
        () => fetchPubMedDiscoveries(journalId, limit),
        () => fetchRssDiscoveries(journalId, limit),
        () => fetchCrossrefDiscoveries(journalId, limit),
      ]);
    case 'bdr':
      return fetchWithFallback(journalId, [
        () => fetchPubMedDiscoveries(journalId, limit),
        () => fetchCrossrefDiscoveries(journalId, limit),
        () => fetchRssDiscoveries(journalId, limit),
      ]);
    case 'smab':
    case 'rmp':
      return fetchWithFallback(journalId, [
        () => fetchCrossrefDiscoveries(journalId, limit),
        () => fetchPubMedDiscoveries(journalId, limit),
      ]);
    case 'cmi':
      return fetchWithFallback(journalId, [
        () => fetchRssDiscoveries(journalId, limit),
        () => fetchPubMedDiscoveries(journalId, limit),
      ]);
    case 'inm':
      return fetchWithFallback(journalId, [
        () => fetchRssDiscoveries(journalId, limit),
        () => fetchCrossrefDiscoveries(journalId, limit),
      ]);
    case 'cme':
      return fetchCrossrefDiscoveries(journalId, limit);
    case 'jzusb':
    case 'eav':
    case 'wjp':
    case 'tn':
    case 'jim':
      return fetchPubMedDiscoveries(journalId, limit);
    case 'bdm':
      return fetchWithFallback(journalId, [
        () => fetchCrossrefDiscoveries(journalId, limit),
        () => fetchPubMedDiscoveries(journalId, limit),
      ]);
    case 'phenomics':
    case 'lifemet':
    case 'medx':
      return fetchWithFallback(journalId, [
        () => fetchPubMedDiscoveries(journalId, limit),
        () => fetchCrossrefDiscoveries(journalId, limit),
      ]);
  }
}

async function translateDiscoveryTitles(items: DiscoveryItem[]): Promise<DiscoveryItem[]> {
  if (!process.env.MINIMAX_API_KEY) return items;
  const translated = await Promise.all(items.map(async item => {
    const result = await translateToChinese(item.title, { newsTitle: true });
    if (!result.originalText || result.translatedText === item.title) return item;
    return { ...item, title: result.translatedText, titleEn: item.title };
  }));
  return translated;
}

export function mergeDiscoveryCacheWithStale(
  fresh: DiscoveryCacheData,
  stale: DiscoveryCacheData | null,
): DiscoveryCacheData {
  if (!stale || stale.discoveries.length === 0) return fresh;

  const mergedItems: DiscoveryItem[] = [];
  const mergedSources = {} as DiscoveryCacheData['sources'];
  let hasFreshItems = false;

  for (const journal of DISCOVERY_JOURNALS) {
    const freshSource = fresh.sources[journal.id];
    const freshItems = fresh.discoveries.filter((item) => item.journalId === journal.id);
    if ((freshSource?.fetched ?? 0) > 0 && freshItems.length > 0) {
      hasFreshItems = true;
      mergedItems.push(...freshItems);
      mergedSources[journal.id] = freshSource;
      continue;
    }

    const staleItems = stale.discoveries.filter((item) => item.journalId === journal.id);
    if (staleItems.length > 0) {
      mergedItems.push(...staleItems);
      mergedSources[journal.id] = { fetched: staleItems.length, available: false };
    } else {
      mergedSources[journal.id] = freshSource ?? { fetched: 0, available: false };
    }
  }

  return {
    discoveries: sortDiscoveries(mergedItems).slice(0, MAX_TOTAL_DISCOVERIES),
    updatedAt: hasFreshItems ? fresh.updatedAt : stale.updatedAt,
    sources: mergedSources,
  };
}

export async function refreshDiscoveries(): Promise<DiscoveryCacheData> {
  const ids = DISCOVERY_JOURNALS.map((journal) => journal.id);
  const settled = await Promise.allSettled(
    ids.map((id) => fetchJournalDiscoveries(id, PER_JOURNAL_LIMIT)),
  );
  const sources = {} as DiscoveryCacheData['sources'];
  const collected: DiscoveryItem[] = [];

  settled.forEach((result, index) => {
    const id = ids[index];
    if (result.status === 'fulfilled') {
      collected.push(...result.value);
      sources[id] = { fetched: result.value.length, available: true };
      return;
    }
    console.error(`[Discoveries] ${id} failed:`, result.reason);
    sources[id] = { fetched: 0, available: false };
  });

  const sorted = sortDiscoveries(collected);
  const discoveries = await translateDiscoveryTitles(sorted.slice(0, MAX_TOTAL_DISCOVERIES));
  return { discoveries, updatedAt: new Date().toISOString(), sources };
}
