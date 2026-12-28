import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiscoveryCacheData, DiscoveryItem } from '@/data/discoveries';
import {
  extractJbrCoverUrl,
  inferDiscoveryArticleType,
  mapCrossrefWork,
  mapPubMedSummary,
  mergeDiscoveryCacheWithStale,
  parseDiscoveryRss,
  refreshDiscoveries,
  sortDiscoveries,
} from '@/lib/discoveries';

describe('parseDiscoveryRss', () => {
  it('extracts journal metadata and omits corrections', () => {
    const xml = `
      <rdf:RDF>
        <item rdf:about="https://example.com/a">
          <title><![CDATA[Macrophage signaling in inflammation]]></title>
          <link>https://example.com/a</link>
          <dc:creator>Author One</dc:creator>
          <dc:creator>Author Two</dc:creator>
          <dc:date>2026-07-17</dc:date>
          <prism:doi>10.1000/example</prism:doi>
          <prism:volume>18</prism:volume>
          <prism:number>4</prism:number>
        </item>
        <item rdf:about="https://example.com/correction">
          <title>Author Correction: Previous article</title>
          <link>https://example.com/correction</link>
          <dc:date>2026-07-18</dc:date>
        </item>
      </rdf:RDF>`;

    const items = parseDiscoveryRss(xml, 'cmi');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      journalId: 'cmi',
      doi: '10.1000/example',
      authors: ['Author One', 'Author Two'],
      publishedAt: '2026-07-17',
      volume: '18',
      issue: '4',
    });
  });

  it('cleans double-escaped and malformed JBR markup while preserving scientific inequalities', () => {
    const xml = `
      <rdf:RDF>
        <item>
          <title><![CDATA[Combating &amp;lt;i&amp;lt;Pseudomonas aeruginosa&amp;lt;/i&amp;lt; biofilms (P &lt; 0.05)]]></title>
          <link>https://example.com/jbr</link>
          <dc:date>2026-11-28</dc:date>
          <description><![CDATA[&lt;br/&gt;&lt;p&gt;&amp;lt;p&amp;lt;Biofilms form on biotic surfaces (&amp;lt;italic&amp;lt;e.g.&amp;lt;/italic&amp;lt;, living tissues) with P &lt; 0.05.]]></description>
        </item>
      </rdf:RDF>`;

    const [item] = parseDiscoveryRss(xml, 'jbr');
    expect(item.title).toBe('Combating Pseudomonas aeruginosa biofilms (P < 0.05)');
    expect(item.summary).toBe('Biofilms form on biotic surfaces (e.g., living tissues) with P < 0.05.');
  });

  it('parses Karger RSS for Kidney Diseases and strips leading Abstract label', () => {
    const xml = `
      <rss><channel>
        <item>
          <title>Subclinical Acute Kidney Disease</title>
          <link>https://karger.com/kdd/article/12/1/869/955889</link>
          <pubDate>Tue, 29 Sep 2026 00:00:00 GMT</pubDate>
          <description>&lt;span class="paragraphSection"&gt;&lt;div class="boxTitle"&gt;Abstract&lt;/div&gt;&lt;strong&gt;Introduction:&lt;/strong&gt; Defective renal repair after AKI.&lt;/span&gt;</description>
        </item>
      </channel></rss>`;

    const [item] = parseDiscoveryRss(xml, 'kd');
    expect(item).toMatchObject({
      journalId: 'kd',
      publishedAt: '2026-09-29',
      summary: 'Introduction: Defective renal repair after AKI.',
      city: '南京',
    });
  });

  it('parses Wiley RSS for iNew Medicine using guid DOI and dc:description', () => {
    const xml = `
      <rdf:RDF>
        <item>
          <link>https://onlinelibrary.wiley.com/doi/10.1002/inm3.70091?af=R</link>
          <dc:date>2026-12-21T02:59:02-08:00</dc:date>
          <guid isPermaLink="false">10.1002/inm3.70091</guid>
          <title>Risk Prediction of Coronary Atherosclerotic Plaque</title>
          <description>iNew Medicine, Volume 2, Issue 4, EarlyView.</description>
          <dc:description>We developed two nomograms using inflammatory-metabolic biomarkers. ABSTRACT Objective: Validate risk stratification.</dc:description>
        </item>
      </rdf:RDF>`;

    const [item] = parseDiscoveryRss(xml, 'inm');
    expect(item).toMatchObject({
      journalId: 'inm',
      doi: '10.1002/inm3.70091',
      url: 'https://doi.org/10.1002/inm3.70091',
      publishedAt: '2026-12-21',
      volume: '2',
      issue: '4',
      city: '合肥',
    });
    expect(item.summary).toContain('We developed two nomograms');
    expect(item.summary).not.toContain('EarlyView');
  });

  it('parses ScienceDirect RSS, filters Erratum/Corrigendum, and avoids metadata summary', () => {
    const xml = `
      <rss><channel>
        <item>
          <title><![CDATA[Erratum regarding duplicated references]]></title>
          <description><![CDATA[<p>Publication date: 2026</p><p><b>Source:</b> Engineered Regeneration, Volume 7</p><p>Author(s): </p>]]></description>
          <link>https://www.sciencedirect.com/science/article/pii/ERR1</link>
        </item>
        <item>
          <title><![CDATA[Corrigendum to previous article]]></title>
          <description><![CDATA[<p>Publication date: 2026</p><p><b>Source:</b> Engineered Regeneration, Volume 7</p>]]></description>
          <link>https://www.sciencedirect.com/science/article/pii/CORR1</link>
        </item>
        <item>
          <title><![CDATA[Repair of osteochondral lesions]]></title>
          <description><![CDATA[<p>Publication date: 2026</p><p><b>Source:</b> Engineered Regeneration, Volume 7</p><p>Author(s): Benjamin Holmes, Sai V. Batchu</p>]]></description>
          <link>https://www.sciencedirect.com/science/article/pii/S2666138126000228</link>
        </item>
      </channel></rss>`;

    const items = parseDiscoveryRss(xml, 'er');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      journalId: 'er',
      publishedAt: '2026-01-01',
      volume: '7',
      authors: ['Benjamin Holmes', 'Sai V. Batchu'],
      summary: undefined,
    });
  });
});

describe('mapCrossrefWork', () => {
  it('maps CME Crossref work with JATS abstract and exact published date', () => {
    const item = mapCrossrefWork({
      DOI: '10.53964/cme.2026004',
      title: ['Environmental Heat and Cold Burden.'],
      abstract: '<jats:title>Abstract</jats:title><jats:p>Global analysis of exposure risks.</jats:p>',
      author: [{ family: 'Deng', given: 'Jiajun' }, { family: 'Li', given: 'Wenjie' }],
      published: { 'date-parts': [[2026, 11, 24]] },
      volume: '3',
      page: '4',
      type: 'journal-article',
    }, 'cme');

    expect(item).toMatchObject({
      journalId: 'cme',
      doi: '10.53964/cme.2026004',
      publishedAt: '2026-11-24',
      summary: 'Global analysis of exposure risks.',
      authors: ['Deng Jiajun', 'Li Wenjie'],
      volume: '3',
      pages: '4',
      city: '合肥',
    });
  });

  it('prefers exact created date over year-only published date for ER and skips corrigenda', () => {
    const item = mapCrossrefWork({
      DOI: '10.1016/j.engreg.2026.08.002',
      title: ['Dual-crosslinked thermosensitive hydrogel'],
      published: { 'date-parts': [[2026]] },
      created: { 'date-parts': [[2026, 11, 26]] },
      volume: '7',
      page: '204-221',
    }, 'er');
    expect(item?.publishedAt).toBe('2026-11-26');

    const skipped = mapCrossrefWork({
      DOI: '10.1016/j.engreg.2026.03.002',
      title: ['Corrigendum to hemostatic dressing'],
      published: { 'date-parts': [[2026]] },
      created: { 'date-parts': [[2026, 9, 17]] },
    }, 'er');
    expect(skipped).toBeNull();
  });
});

describe('mapPubMedSummary', () => {
  it('maps PubMed metadata to a CJNM discovery', () => {
    const item = mapPubMedSummary({
      uid: '12345',
      title: 'Natural product discovery.',
      sortpubdate: '2026/07/01 00:00',
      authors: [{ name: 'Wang N' }, { name: 'Sun C' }],
      pubtype: ['Journal Article'],
      articleids: [{ idtype: 'doi', value: '10.1016/example' }],
      volume: '24',
      issue: '7',
      pages: '1-9',
    });

    expect(item).toMatchObject({
      id: 'cjnm-12345',
      title: 'Natural product discovery',
      doi: '10.1016/example',
      authors: ['Wang N', 'Sun C'],
      publishedAt: '2026-07-01',
    });
  });

  it('maps PubMed metadata to a CMI discovery when journalId is specified', () => {
    const item = mapPubMedSummary({
      uid: '43228843',
      title: 'Cytokine networks in autoimmune inflammation.',
      sortpubdate: '2026/12/15 00:00',
      authors: [{ name: 'Li X' }],
      pubtype: ['Review'],
      articleids: [{ idtype: 'doi', value: '10.1038/s41423-026-00001-x' }],
    }, 'cmi');

    expect(item).toMatchObject({
      id: 'cmi-43228843',
      journalId: 'cmi',
      journal: 'Cellular & Molecular Immunology',
      articleType: '综述',
      doi: '10.1038/s41423-026-00001-x',
      publishedAt: '2026-12-15',
    });
  });
});

describe('refreshDiscoveries PubMed fallback', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('falls back to PubMed when CMI RSS returns 503 and refreshes all 20 journals', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('nature.com/cmi.rss')) {
        return new Response('Backend is unhealthy', { status: 503 });
      }
      if (url.includes('jbr-pub.org.cn/rss/current.xml')) {
        return new Response(
          `<rdf:RDF><item><title>JBR study</title><link>https://example.com/jbr</link><dc:date>2026-12-10</dc:date></item></rdf:RDF>`,
          { status: 200 },
        );
      }
      if (url.includes('karger.com/rss/site_1000121/1000063.xml')) {
        return new Response(
          `<rss><channel><item><title>KD study</title><link>https://karger.com/kdd/1</link><pubDate>Tue, 29 Sep 2026 00:00:00 GMT</pubDate><description>Abstract Renal study.</description></item></channel></rss>`,
          { status: 200 },
        );
      }
      if (url.includes('onlinelibrary.wiley.com/feed/30672767/most-recent')) {
        return new Response(
          `<rdf:RDF><item><title>iNew study</title><link>https://onlinelibrary.wiley.com/doi/10.1002/inm3.1</link><guid>10.1002/inm3.1</guid><dc:date>2026-12-21T00:00:00Z</dc:date><dc:description>Summary text.</dc:description></item></rdf:RDF>`,
          { status: 200 },
        );
      }
      if (url.includes('api.crossref.org/journals/2666-1381/works')) {
        return Response.json({
          message: {
            items: [{
              DOI: '10.1016/j.engreg.2026.08.002',
              title: ['ER study'],
              published: { 'date-parts': [[2026]] },
              created: { 'date-parts': [[2026, 11, 26]] },
            }],
          },
        });
      }
      if (url.includes('api.crossref.org/journals/3005-7086/works')) {
        return Response.json({
          message: {
            items: [{
              DOI: '10.53964/cme.2026004',
              title: ['CME study'],
              published: { 'date-parts': [[2026, 11, 24]] },
              abstract: '<jats:p>Epidemiology summary.</jats:p>',
            }],
          },
        });
      }
      if (url.includes('api.crossref.org/journals/2522-8552/works')) {
        return Response.json({
          message: {
            items: [{
              DOI: '10.1631/bdm.2600191',
              title: ['BDM study'],
              published: { 'date-parts': [[2026, 12, 22]] },
            }],
          },
        });
      }
      if (url.includes('api.crossref.org/journals/2662-7663/works')) {
        return Response.json({
          message: {
            items: [{
              DOI: '10.1007/s43393-026-00001-x',
              title: ['SMAB study'],
              published: { 'date-parts': [[2026, 12, 14]] },
            }],
          },
        });
      }
      if (url.includes('api.crossref.org/journals/2666-5557/works')) {
        return Response.json({
          message: {
            items: [{
              DOI: '10.1016/j.radmp.2026.12.001',
              title: ['RMP study'],
              published: { 'date-parts': [[2026, 12]] },
              created: { 'date-parts': [[2026, 12, 10]] },
            }],
          },
        });
      }
      if (url.includes('esearch.fcgi')) {
        const pmMap: Array<[string, string]> = [
          ['Cell%20Mol%20Immunol', '43228843'],
          ['Chinese%20Journal%20of%20Natural%20Medicines', '43072981'],
          ['Smart%20Medicine', '43067906'],
          ['BioDesign%20Research', '42960151'],
          ['J%20Zhejiang%20Univ%20Sci%20B', '43115096'],
          ['Eye%20Vis', '43173467'],
          ['World%20J%20Pediatr', '43228945'],
          ['Phenomics', '42999755'],
          ['Life%20Metab', '43115449'],
          ['Transl%20Neurodegener', '43218553'],
          ['Med-X', '43206487'],
          ['J%20Integr%20Med', '43223737'],
        ];
        for (const [needle, uid] of pmMap) {
          if (url.includes(needle)) {
            return Response.json({ esearchresult: { idlist: [uid] } });
          }
        }
      }
      if (url.includes('esummary.fcgi')) {
        const uid = url.match(/id=(\d+)/)?.[1] ?? '';
        return Response.json({
          result: {
            uids: [uid],
            [uid]: {
              uid,
              title: `PubMed study ${uid}.`,
              sortpubdate: '2026/12/20 00:00',
              authors: [{ name: 'Zhang Y' }],
            },
          },
        });
      }
      return new Response('unexpected', { status: 404 });
    });

    const refreshed = await refreshDiscoveries();
    const expectedIds = [
      'jbr', 'cjnm', 'kd', 'er', 'sm', 'bdr', 'smab', 'rmp',
      'cmi', 'inm', 'cme',
      'jzusb', 'bdm', 'eav', 'wjp',
      'phenomics', 'lifemet', 'tn', 'medx', 'jim',
    ] as const;
    for (const id of expectedIds) {
      expect(refreshed.sources[id]).toEqual({ fetched: 1, available: true });
    }
    expect(refreshed.discoveries.some((item) => item.journalId === 'cmi' && item.id === 'cmi-43228843')).toBe(true);
    expect(refreshed.discoveries.some((item) => item.journalId === 'er' && item.publishedAt === '2026-11-26')).toBe(true);
    expect(refreshed.discoveries.some((item) => item.journalId === 'smab' && item.doi === '10.1007/s43393-026-00001-x')).toBe(true);
    expect(refreshed.discoveries.some((item) => item.journalId === 'rmp' && item.doi === '10.1016/j.radmp.2026.12.001')).toBe(true);
    expect(refreshed.discoveries.some((item) => item.journalId === 'bdm' && item.doi === '10.1631/bdm.2600191')).toBe(true);
    expect(refreshed.discoveries.some((item) => item.journalId === 'inm' && item.doi === '10.1002/inm3.1')).toBe(true);
    expect(refreshed.discoveries.some((item) => item.journalId === 'cme' && item.doi === '10.53964/cme.2026004')).toBe(true);
  });
});

describe('discovery ordering and labels', () => {
  it('orders newest records first', () => {
    const base = {
      journalId: 'jbr',
      journal: 'JBR',
      institution: '南京医科大学',
      city: '南京',
      title: 'Article',
      authors: [],
      articleType: '研究论文',
      url: 'https://example.com',
    } satisfies Omit<DiscoveryItem, 'id' | 'publishedAt'>;
    const sorted = sortDiscoveries([
      { ...base, id: 'old', publishedAt: '2026-01-01' },
      { ...base, id: 'new', publishedAt: '2026-07-01' },
    ]);
    expect(sorted.map(item => item.id)).toEqual(['new', 'old']);
  });

  it('recognizes review and commentary titles', () => {
    expect(inferDiscoveryArticleType('A systematic review')).toBe('综述');
    expect(inferDiscoveryArticleType('Editorial commentary')).toBe('评论');
    expect(inferDiscoveryArticleType('Experimental study')).toBe('研究论文');
  });

  it('extracts current issue cover URL from JBR homepage markup', () => {
    const html = `
      <script>
      var catalog = {"year":"2026","issue":"6","coverImgSrc":"journal/article/swyxyjzzywb/2026/6/5def066c-f558-4dca-82fc-4eeb62b25d7e.jpg"};
      </script>
    `;
    expect(extractJbrCoverUrl(html)).toBe(
      'http://www.jbr-pub.org.cn/fileSWYXYJZZYWB/journal/article/swyxyjzzywb/2026/6/5def066c-f558-4dca-82fc-4eeb62b25d7e.jpg',
    );
  });

  it('preserves stale journal entries when a partial refresh misses some journals', () => {
    const baseSources = Object.fromEntries(
      [
        'jbr', 'cjnm', 'kd', 'er', 'sm', 'bdr', 'smab', 'rmp',
        'cmi', 'inm', 'cme',
        'jzusb', 'bdm', 'eav', 'wjp',
        'phenomics', 'lifemet', 'tn', 'medx', 'jim',
      ].map((id) => [id, { fetched: 0, available: false }]),
    ) as DiscoveryCacheData['sources'];

    const staleItem: DiscoveryItem = {
      id: 'cme-stale',
      journalId: 'cme',
      journal: 'Clinical and Molecular Epidemiology',
      institution: '安徽医科大学公共卫生学院等',
      city: '合肥',
      title: 'Stale CME paper',
      authors: [],
      articleType: '研究论文',
      publishedAt: '2026-11-24',
      url: 'https://doi.org/10.53964/cme.2026004',
    };
    const freshItem: DiscoveryItem = {
      id: 'kd-fresh',
      journalId: 'kd',
      journal: 'Kidney Diseases',
      institution: '南京大学医学院附属金陵医院等',
      city: '南京',
      title: 'Fresh KD paper',
      authors: [],
      articleType: '研究论文',
      publishedAt: '2026-12-20',
      url: 'https://karger.com/kdd/1',
    };

    const merged = mergeDiscoveryCacheWithStale(
      {
        discoveries: [freshItem],
        updatedAt: '2026-12-28T02:00:00.000Z',
        sources: { ...baseSources, kd: { fetched: 1, available: true } },
      },
      {
        discoveries: [staleItem],
        updatedAt: '2026-12-27T02:00:00.000Z',
        sources: { ...baseSources, cme: { fetched: 1, available: true } },
      },
    );

    expect(merged.updatedAt).toBe('2026-12-28T02:00:00.000Z');
    expect(merged.discoveries.map((entry) => entry.id)).toEqual(['kd-fresh', 'cme-stale']);
    expect(merged.sources.kd).toEqual({ fetched: 1, available: true });
    expect(merged.sources.cme).toEqual({ fetched: 1, available: false });
  });
});
