import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ProductAliases, ProductBackgroundSection, ProductSpecsSection, ProductTechnicalAttributes, ProductUsageSection,
} from '@/components/ProductDetailContent';
import { categorizeProductAttributes, getProductDetailCopy, buildProductLegacyUsageGroups } from '@/lib/product-detail-content';
import type { Product, ProductAttributeItem } from '@/types/Product';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ProductAliases', () => {
  it('clamps to one line on mobile by default and expands/collapses on click when overflowing', () => {
    const callbacks: ResizeObserverCallback[] = [];
    const OriginalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    };

    try {
      render(
        <ProductAliases aliases="示例别名一, 示例别名二, 示例别名三, 示例别名四, 示例别名五" />,
      );

      const textSpan = screen.getByText('示例别名一、示例别名二、示例别名三、示例别名四、示例别名五');
      expect(textSpan.className).toContain('line-clamp-1');
      expect(textSpan.className).toContain('md:line-clamp-none');
      expect(screen.queryByRole('button', { name: '展开' })).toBeNull();

      Object.defineProperty(textSpan, 'clientHeight', { configurable: true, value: 24 });
      Object.defineProperty(textSpan, 'scrollHeight', { configurable: true, value: 72 });
      act(() => {
        for (const cb of callbacks) cb([], {} as ResizeObserver);
      });

      const expandBtn = screen.getByRole('button', { name: '展开' });
      expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
      expect(expandBtn.className).toContain('md:hidden');

      fireEvent.click(expandBtn);
      expect(textSpan.className).not.toContain('line-clamp-1');
      const collapseBtn = screen.getByRole('button', { name: '收起' });
      expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');

      fireEvent.click(collapseBtn);
      expect(textSpan.className).toContain('line-clamp-1');
      expect(screen.getByRole('button', { name: '展开' })).toHaveAttribute('aria-expanded', 'false');
    } finally {
      globalThis.ResizeObserver = OriginalResizeObserver;
    }
  });
});

describe('ProductTechnicalAttributes reactivity table layout', () => {
  it('prevents mid-word wrapping in headers, species, application, and dilution columns', () => {
    const attributes: ProductAttributeItem[] = [
      {
        id: 'attr-1',
        key: 'reactivity_table',
        label: '反应性数据::应用与物种反应性',
        value: JSON.stringify([
          {
            application: 'ChIC/CUT&RUN-seq',
            species: 'Human',
            dilution: '1/1000 - 1/10000',
            notes: '示例备注说明信息',
          },
        ]),
      },
    ];

    render(<ProductTechnicalAttributes attributes={attributes} />);

    for (const header of ['应用', '物种', '稀释比例', '备注']) {
      expect(screen.getByRole('columnheader', { name: header }).className).toContain('whitespace-nowrap');
    }

    expect(screen.getByRole('cell', { name: 'ChIC/CUT&RUN-seq' }).className).toContain('whitespace-nowrap');
    expect(screen.getByRole('cell', { name: '1/1000 - 1/10000' }).className).toContain('whitespace-nowrap');

    const speciesCell = screen.getByRole('cell', { name: 'Human' });
    expect(speciesCell.className).toContain('min-w-[6rem]');
    expect(speciesCell.className).toContain('[overflow-wrap:normal]');
    expect(speciesCell.className).not.toContain('[overflow-wrap:anywhere]');

    expect(screen.getByRole('cell', { name: '示例备注说明信息' }).className).toContain('[overflow-wrap:break-word]');
  });
});

describe('layered product detail sections', () => {
  it('renders the structured usage table ahead of plain explanations', () => {
    const { usage } = categorizeProductAttributes([
      { id: 'note', key: 'note', label: 'Product Usage Information::补充说明', value: '示例用途说明' },
      {
        id: 'data', key: 'data', label: '反应性数据::推荐条件',
        value: '[{"application":"示例应用","species":"示例物种","dilution":"1:10"}]',
      },
    ]);

    render(<ProductUsageSection group={usage} />);

    const section = screen.getByRole('region', { name: '应用与推荐稀释比例' });
    const table = screen.getByRole('table', { name: '推荐条件' });
    const note = screen.getByText('示例用途说明');
    expect(section).toHaveAttribute('id', 'sec-usage');
    expect(screen.getByText('先看适用实验与工作浓度')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3, name: '推荐条件' })).not.toBeInTheDocument();
    expect(table.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(note.closest('.rounded-xl')).toBeInTheDocument();
    expect(screen.getAllByText('示例物种').some((cell) => cell.closest('.md\\:hidden'))).toBe(true);
  });

  it('uses responsive dual columns for short specs and full rows for long specs', () => {
    const { specs } = categorizeProductAttributes([
      { id: 'size', key: 'size', label: '产品参数::尺寸', value: '2', unit: 'cm' },
      { id: 'detail', key: 'detail', label: '关键信息::操作说明', value: '示例说明' },
    ]);

    if (!specs) throw new Error('缺少示例规格');
    render(<ProductSpecsSection group={specs} id="sec-specs" />);
    const section = screen.getByRole('region', { name: '产品规格与特性' });

    expect(section).toHaveAttribute('id', 'sec-specs');
    expect(section.querySelector('dl')).toHaveClass('sm:grid-cols-2');
    expect(section.querySelector('dl')).not.toHaveClass('dv-kv-list');
    expect(screen.getByText('尺寸').parentElement).not.toHaveClass('sm:col-span-2');
    expect(screen.getByText('操作说明').parentElement).toHaveClass('sm:col-span-2');
    expect(screen.getByText('2 cm')).toBeInTheDocument();
  });

  it('renders physical equipment usage without antibody headings or dilution subtitles', () => {
    const pipettor: Product = {
      id: 'phys-1',
      name: '合成手动移液器',
      catalogNumber: 'SYN-PIPE-01',
      brand: '示例品牌',
      category: '合成材料',
      subcategory: '移液器',
      productUsage: '通用仪器 / 样品移液',
      inStock: true,
    };
    const copy = getProductDetailCopy(pipettor);
    const fallbackGroups = buildProductLegacyUsageGroups(pipettor);
    render(
      <ProductUsageSection
        fallbackGroups={fallbackGroups}
        heading={copy.usageHeading}
        subtitle={copy.usageSubtitle ?? null}
      />,
    );

    expect(screen.getByRole('region', { name: '适用场景' })).toBeInTheDocument();
    expect(screen.getByText('适用范围')).toBeInTheDocument();
    expect(screen.getByText('通用仪器 / 样品移液')).toBeInTheDocument();
    expect(screen.queryByText('抗体资料')).toBeNull();
    expect(screen.queryByText('应用与推荐稀释比例')).toBeNull();
    expect(screen.queryByText('先看适用实验与工作浓度')).toBeNull();
  });

  it('deduplicates units inside TechnicalValue rendering', () => {
    const { specs } = categorizeProductAttributes(
      [{ id: 'r1', key: 'range', label: '量程范围', value: '0.1-2.5 μL', unit: 'μL' }],
      undefined,
      { category: '合成材料' },
    );
    if (!specs) throw new Error('缺少示例规格');
    render(<ProductSpecsSection group={specs} id="sec-specs" />);
    expect(screen.getByText('0.1-2.5 μL')).toBeInTheDocument();
    expect(screen.queryByText('0.1-2.5 μL μL')).toBeNull();
  });
});

describe('product background overflow', () => {
  function renderMeasuredBackground() {
    const { background } = categorizeProductAttributes([
      { id: 'background', key: 'background', label: 'Background::Background', value: '示例背景段落' },
    ]);
    if (!background) throw new Error('缺少示例背景');

    const callbacks: ResizeObserverCallback[] = [];
    let measured: Element | undefined;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { callbacks.push(callback); }
      observe(element: Element) { measured = element; }
      disconnect() {}
    });

    render(<ProductBackgroundSection group={background} />);
    const section = screen.getByRole('region', { name: '靶点背景与补充信息' });

    return {
      section,
      measure(height: number) {
        if (!measured) throw new Error('缺少测量容器');
        Object.defineProperty(measured, 'scrollHeight', { configurable: true, value: height });
        act(() => {
          for (const callback of callbacks) callback([], {} as ResizeObserver);
        });
      },
    };
  }

  it('folds content measured over 20 lines and supports expanding and collapsing', () => {
    const { section, measure } = renderMeasuredBackground();
    measure(576);

    const toggle = screen.getByRole('button', { name: '展开完整背景说明（约 24 行）' });
    const content = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(content).toHaveClass('max-h-[480px]', 'overflow-hidden');
    expect(section.querySelector('.pointer-events-none')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAccessibleName('收起背景说明');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(content).not.toHaveClass('overflow-hidden');
    expect(section.querySelector('.pointer-events-none')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(content).toHaveClass('overflow-hidden');
  });

  it.each([216, 480, 482])('shows all %i pixels of short content without a toggle or fade', (height) => {
    const { section, measure } = renderMeasuredBackground();
    measure(height);

    expect(screen.getByText('示例背景段落')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(section.querySelector('.pointer-events-none')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Background' })).toBeNull();
  });
});
