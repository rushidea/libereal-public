import MarkdownIt from 'markdown-it';

const articleMarkdown = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: false,
});

articleMarkdown.core.ruler.after('inline', 'demote-article-headings', (state) => {
  for (const token of state.tokens) {
    if ((token.type !== 'heading_open' && token.type !== 'heading_close') || !/^h[1-6]$/.test(token.tag)) {
      continue;
    }
    const level = Number(token.tag.slice(1));
    token.tag = `h${Math.min(level + 1, 6)}`;
  }
});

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
