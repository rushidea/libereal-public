import MarkdownIt from 'markdown-it';

const articleMarkdown = new MarkdownIt({
  html: false,
  linkify: false,
  typographer: false,
});

/**
 * The article page renders its own <h1> from front-matter, so a stray body `#`
 * would produce a second h1. Demote only those to h2 and leave every other
 * level as authored — demoting all headings (the previous behaviour) pushed
 * body `##` sections down to <h3>, leaving the page with h1 → h3 and no h2.
 */
articleMarkdown.core.ruler.after('inline', 'normalize-article-headings', (state) => {
  for (const token of state.tokens) {
    if ((token.type !== 'heading_open' && token.type !== 'heading_close') || token.tag !== 'h1') {
      continue;
    }
    token.tag = 'h2';
  }
});

/**
 * Keep internal links followable (they pass ranking signals inside the site) and
 * mark external ones nofollow so article bodies never export authority to
 * third-party hosts. `linkify` stays off so bare "libereal.cn" mentions in
 * existing articles are not auto-linked to an http:// homepage URL.
 */
const defaultLinkOpen =
  articleMarkdown.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

articleMarkdown.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const href = tokens[idx].attrGet('href') ?? '';
  const isInternal = href.startsWith('/') || /^(https?:)?\/\/(www\.)?libereal\.cn(\/|$)/i.test(href);
  if (!isInternal) {
    tokens[idx].attrSet('rel', 'nofollow noopener noreferrer');
    tokens[idx].attrSet('target', '_blank');
  }
  return defaultLinkOpen(tokens, idx, options, env, self);
};

/** Render article Markdown with body headings below the page's own H1. */
export function renderArticleMarkdown(markdown: string): string {
  return articleMarkdown.render(markdown);
}

const ARTICLE_IMAGE_BASE = '/wechat/articles';

/** Resolve relative article image src paths and fill missing/empty alt attributes. */
export function resolveArticleImageAttrs(html: string, slug: string, articleTitle?: string): string {
  let imageIndex = 0;
  const escapedTitle = (articleTitle ?? '')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return html.replace(/<img\b([^>]*)>/gi, (_match, rawAttrs: string) => {
    imageIndex += 1;
    let attrs = rawAttrs.replace(/\bsrc="([^"]+)"/i, (srcMatch, src: string) => {
      if (/^(https?:)?\/\//.test(src) || src.startsWith('/') || src.startsWith('data:')) {
        return srcMatch;
      }
      return `src="${ARTICLE_IMAGE_BASE}/${slug}/${src}"`;
    });

    const altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const hasNonEmptyAlt = Boolean((altMatch?.[1] ?? altMatch?.[2] ?? '').trim());
    if (!hasNonEmptyAlt) {
      const fallbackAlt = escapedTitle ? `${escapedTitle} 配图 ${imageIndex}` : `文章配图 ${imageIndex}`;
      if (altMatch) {
        attrs = attrs.replace(/\balt\s*=\s*(?:"[^"]*"|'[^']*')/i, `alt="${fallbackAlt}"`);
      } else {
        const selfClose = attrs.trimEnd().endsWith('/');
        const baseAttrs = selfClose ? attrs.replace(/\s*\/\s*$/, '') : attrs;
        attrs = `${baseAttrs} alt="${fallbackAlt}"${selfClose ? ' /' : ''}`;
      }
    }

    return `<img${attrs}>`;
  });
}
