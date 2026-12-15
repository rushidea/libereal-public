import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ResearchDeepDiveToc, { type DeepDiveTocItem } from '@/components/research/ResearchDeepDiveToc';

const sections = [
  { id: 'synthetic-intro', number: '01', label: '示例说明' },
  { id: 'synthetic-sources', number: '02', label: '示例来源', description: '用于测试的目录说明' },
] satisfies readonly DeepDiveTocItem[];

describe('research article directory', () => {
  it('closes the mobile disclosure and moves keyboard focus to the selected section and back to the page top', () => {
    render(
      <>
        <header id="page-top" tabIndex={-1}>示例文章</header>
        <ResearchDeepDiveToc items={sections} />
        <section id="synthetic-intro" tabIndex={-1}>示例内容</section>
        <section id="synthetic-sources" tabIndex={-1}>示例参考文献</section>
      </>,
    );

    const mobileNav = screen.getByRole('navigation', { name: '移动端页面目录', hidden: true });
    const disclosure = mobileNav.closest('details');
    expect(disclosure).not.toBeNull();

    disclosure!.open = true;
    const sourcesLink = within(mobileNav).getByRole('link', { name: /示例来源/ });
    expect(sourcesLink).toHaveAttribute('href', '#synthetic-sources');
    fireEvent.click(sourcesLink);
    expect(disclosure).not.toHaveAttribute('open');
    expect(screen.getByText('示例参考文献')).toHaveFocus();
    expect(sourcesLink).toHaveAttribute('aria-current', 'location');

    disclosure!.open = true;
    fireEvent.click(within(mobileNav).getByRole('link', { name: '返回页首' }));
    expect(disclosure).not.toHaveAttribute('open');
    expect(screen.getByText('示例文章')).toHaveFocus();
    expect(within(mobileNav).getByText('示例说明').closest('a')).toHaveAttribute('aria-current', 'location');
  });
});
