import { describe, expect, it } from 'vitest';
import { renderArticleMarkdown, resolveArticleImageAttrs } from '@/lib/seo/article-markdown';

describe('renderArticleMarkdown', () => {
  it('keeps authored heading levels and demotes only stray h1 to h2', () => {
    const html = renderArticleMarkdown('# Section one\n\n## Section two\n\n### Section three\n\n#### Section four\n\n##### Section five\n\n###### Section six');
    expect(html).toContain('<h2>Section one</h2>');
    expect(html).toContain('<h2>Section two</h2>');
    expect(html).toContain('<h3>Section three</h3>');
    expect(html).toContain('<h4>Section four</h4>');
    expect(html).toContain('<h5>Section five</h5>');
    expect(html).toContain('<h6>Section six</h6>');
    expect(html).not.toContain('<h1>');
  });

  it('keeps raw HTML escaped and preserves Markdown links and images', () => {
    const html = renderArticleMarkdown('[reference](https://example.com)\n\n![figure](diagram.png)\n\n<script>alert(1)</script>');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('>reference</a>');
    expect(html).toContain('<img src="diagram.png" alt="figure"');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
  });

  it('marks external links nofollow and leaves internal links followable', () => {
    const html = renderArticleMarkdown('[external](https://example.com)\n\n[internal](/products/categories/elisa-kits)\n\n[absolute](https://libereal.cn/products)');
    expect(html).toMatch(/<a href="https:\/\/example\.com" rel="nofollow noopener noreferrer" target="_blank">external<\/a>/);
    expect(html).toContain('<a href="/products/categories/elisa-kits">internal</a>');
    expect(html).toContain('<a href="https://libereal.cn/products">absolute</a>');
    expect(html).not.toMatch(/href="\/products\/categories\/elisa-kits"[^>]*nofollow/);
  });

  it('does not auto-link bare domain mentions', () => {
    const html = renderArticleMarkdown('货号这东西别光看名字，libereal.cn 上按货号搜一下。');
    expect(html).not.toContain('<a');
    expect(html).toContain('libereal.cn');
  });
});

describe('resolveArticleImageAttrs', () => {
  it('rewrites relative src paths and fills missing or empty alt attributes', () => {
    const html = '<p><img src="cover.png" alt=""><img src="https://cdn.example/a.png"><img src="detail.png" alt="实验示意图"></p>';
    const resolved = resolveArticleImageAttrs(html, '001-freezer-archaeology', '冰箱考古');
    expect(resolved).toContain('src="/wechat/articles/001-freezer-archaeology/cover.png" alt="冰箱考古 配图 1"');
    expect(resolved).toContain('src="https://cdn.example/a.png" alt="冰箱考古 配图 2"');
    expect(resolved).toContain('src="/wechat/articles/001-freezer-archaeology/detail.png" alt="实验示意图"');
  });
});
