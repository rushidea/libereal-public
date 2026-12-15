import { fireEvent, render, screen, within } from '@testing-library/react';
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
  ])('gives the overview and page top unique focus targets on %s', async (slug) => {
    const { container } = render(await ResearchTopicPage({ params: Promise.resolve({ slug }) }));
    const desktopNav = screen.getByRole('navigation', { name: '本页目录' });
    const overviewLink = within(desktopNav).getByRole('link', { name: '概述' });
    const topLink = within(desktopNav).getByRole('link', { name: '返回页首' });

    expect(overviewLink).toHaveAttribute('href', '#overview');
    expect(topLink).toHaveAttribute('href', '#page-top');
    expect(container.querySelectorAll('#overview')).toHaveLength(1);
    expect(container.querySelectorAll('#page-top')).toHaveLength(1);
    expect(container.querySelector('#page-top #overview')).toBeInstanceOf(HTMLElement);

    fireEvent.click(overviewLink);
    expect(container.querySelector('#overview')).toHaveFocus();
    fireEvent.click(topLink);
    expect(container.querySelector('#page-top')).toHaveFocus();
  });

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
