import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ResearchTopicPage from '@/app/research/trends/[slug]/page';
import ResearchDeepDiveToc, { type DeepDiveTocItem } from '@/components/research/ResearchDeepDiveToc';

vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));

const sections = [
  { id: 'synthetic-intro', number: '01', label: '示例说明' },
  { id: 'synthetic-sources', number: '02', label: '示例来源', description: '用于测试的目录说明' },
] satisfies readonly DeepDiveTocItem[];

describe('research article directory', () => {
  it.each([
    'ai-phenotyping-experimental-decision-support',
    'cryo-em-in-situ-structural-dynamics',
  ])('links the directory and the end of the article to the same compact page top on %s', async (slug) => {
    const { container } = render(await ResearchTopicPage({ params: Promise.resolve({ slug }) }));
    const main = screen.getByRole('main');
    const desktopNav = screen.getByRole('navigation', { name: '本页目录' });
    const overviewLink = within(desktopNav).getByRole('link', { name: '概述' });
    const directoryTopLink = within(desktopNav).getByRole('link', { name: '返回页首' });
    const articleTopLink = within(main).getAllByRole('link', { name: '返回页首' })
      .find((link) => !link.closest('nav'));
    const pageTop = container.querySelector('#page-top');
    const overview = container.querySelector('#overview');

    expect(overviewLink).toHaveAttribute('href', '#overview');
    expect(directoryTopLink).toHaveAttribute('href', '#page-top');
    expect(articleTopLink).toHaveAttribute('href', '#page-top');
    expect(container.querySelectorAll('#overview')).toHaveLength(1);
    expect(container.querySelectorAll('#page-top')).toHaveLength(1);
    expect(main.firstElementChild).toBe(pageTop);
    expect(pageTop).toHaveClass('block', 'h-px');
    expect(pageTop).toHaveAttribute('tabindex', '-1');
    expect(pageTop?.nextElementSibling).toBe(overview);

    fireEvent.click(overviewLink);
    expect(overview).toHaveFocus();
    fireEvent.click(directoryTopLink);
    expect(pageTop).toHaveFocus();
  });

  it('closes the mobile disclosure and focuses and scrolls to the start of the page top', async () => {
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

    const pageTop = screen.getByText('示例文章');
    const scrollIntoView = vi.fn(() => {
      expect(disclosure).not.toHaveAttribute('open');
      expect(pageTop).toHaveFocus();
    });
    pageTop.scrollIntoView = scrollIntoView;

    disclosure!.open = true;
    const topLink = within(mobileNav).getByRole('link', { name: '返回页首' });
    expect(fireEvent.click(topLink, { ctrlKey: true })).toBe(true);
    expect(disclosure).toHaveAttribute('open');
    expect(screen.getByText('示例参考文献')).toHaveFocus();

    expect(fireEvent.click(topLink)).toBe(true);
    expect(disclosure).not.toHaveAttribute('open');
    expect(pageTop).toHaveFocus();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start', behavior: 'instant' }));
    expect(within(mobileNav).getByText('示例说明').closest('a')).toHaveAttribute('aria-current', 'location');
  });
});
