import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiscoveryItem } from '@/data/discoveries';
import {
  inferDiscoveryArticleType,
  mapPubMedSummary,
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

  it('falls back to PubMed when CMI RSS returns 503', async () => {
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
      if (url.includes('esearch.fcgi') && url.includes('Cell%20Mol%20Immunol')) {
        return Response.json({ esearchresult: { idlist: ['43228843'] } });
      }
      if (url.includes('esummary.fcgi') && url.includes('43228843')) {
        return Response.json({
          result: {
            uids: ['43228843'],
            '43228843': {
              uid: '43228843',
              title: 'T cell exhaustion study.',
              sortpubdate: '2026/12/20 00:00',
              authors: [{ name: 'Zhang Y' }],
              articleids: [{ idtype: 'doi', value: '10.1038/s41423-026-99999-z' }],
            },
          },
        });
      }
      if (url.includes('esearch.fcgi') && url.includes('Chinese%20Journal%20of%20Natural%20Medicines')) {
        return Response.json({ esearchresult: { idlist: ['43072981'] } });
      }
      if (url.includes('esummary.fcgi') && url.includes('43072981')) {
        return Response.json({
          result: {
            uids: ['43072981'],
            '43072981': {
              uid: '43072981',
              title: 'CJNM study.',
              sortpubdate: '2026/12/01 00:00',
              authors: [{ name: 'Shen H' }],
            },
          },
        });
      }
      return new Response('unexpected', { status: 404 });
    });

    const refreshed = await refreshDiscoveries();
    expect(refreshed.sources.cmi).toEqual({ fetched: 1, available: true });
    expect(refreshed.sources.jbr).toEqual({ fetched: 1, available: true });
    expect(refreshed.sources.cjnm).toEqual({ fetched: 1, available: true });
    expect(refreshed.discoveries.some((item) => item.journalId === 'cmi' && item.id === 'cmi-43228843')).toBe(true);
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
});
