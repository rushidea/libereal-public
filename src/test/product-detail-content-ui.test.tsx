import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProductAliases, ProductTechnicalAttributes } from '@/components/ProductDetailContent';
import type { ProductAttributeItem } from '@/types/Product';

afterEach(() => {
  cleanup();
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
