import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProductFacetSidebar from '@/components/catalog/ProductFacetSidebar';
import type { FacetGroup, FacetOption } from '@/lib/product-facet-profiles';

afterEach(cleanup);

function option(value: string, count: number, selected = false): FacetOption {
  return { value, label: value, count, selected };
}

const handlers = () => ({
  onToggle: vi.fn(),
  onCategoryChange: vi.fn(),
  onSubBrandChange: vi.fn(),
});

const hostGroup: FacetGroup = {
  key: 'host', kind: 'host', label: '宿主来源', mode: 'multi', defaultVisibleCount: 8,
  options: Array.from({ length: 14 }, (_, i) => option(`Host ${i + 1}`, 23 - i, i === 13)),
};

describe('ProductFacetSidebar', () => {
  it('renders declarative groups and counts, keeps selected tail values visible, and expands the list', () => {
    const props = handlers();
    render(<ProductFacetSidebar facets={[hostGroup]} {...props} />);
    const group = screen.getByRole('group', { name: /宿主来源/ });
    expect(within(group).getAllByRole('checkbox')).toHaveLength(9);
    expect(within(group).getByText('23').classList.contains('tabular-nums')).toBe(true);
    expect(within(group).getByText('(1)').classList.contains('tabular-nums')).toBe(true);
    expect(within(group).getByRole('checkbox', { name: /Host 14/ })).toHaveProperty('checked', true);

    const expand = within(group).getByRole('button', { name: '展开更多 (+5)' });
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(expand);
    expect(within(group).getAllByRole('checkbox')).toHaveLength(14);
    expect(within(group).getByRole('button', { name: '收起' }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(within(group).getByText('Host 12').closest('label')!);
    expect(props.onToggle).toHaveBeenCalledWith('host', 'Host 12');
    fireEvent.click(within(group).getByRole('button', { name: '收起' }));
    expect(within(group).getAllByRole('checkbox')).toHaveLength(9);
  });

  it('searches within a large group without hiding checked options', () => {
    render(<ProductFacetSidebar facets={[hostGroup]} {...handlers()} />);
    const group = screen.getByRole('group', { name: /宿主来源/ });
    fireEvent.change(within(group).getByRole('searchbox', { name: '搜索宿主来源' }), { target: { value: 'host 12' } });
    expect(within(group).getAllByRole('checkbox')).toHaveLength(2);
    expect(within(group).getByText('Host 12')).toBeTruthy();
    expect(within(group).getByRole('checkbox', { name: /Host 14/ })).toHaveProperty('checked', true);
  });

  it('uses a single category radio and an independent brand sub-brand radio', () => {
    const props = handlers();
    const category: FacetGroup = {
      key: 'category', kind: 'category', label: '产品分类', mode: 'single', defaultVisibleCount: 8,
      options: [option('材料合成', 4), option('ELISA试剂盒', 7)],
    };
    const brand: FacetGroup = {
      key: 'brand', kind: 'brand', label: '品牌', mode: 'multi', defaultVisibleCount: 10,
      options: [
        { ...option('Fixture Brand A', 5, true), subOptions: [option('Series 1', 2, true), option('Series 2', 3)] },
        option('Fixture Brand B', 4),
      ],
    };
    const { rerender } = render(<ProductFacetSidebar facets={[category, brand]} {...props} />);
    fireEvent.click(screen.getByRole('radio', { name: /材料合成/ }));
    expect(props.onCategoryChange).toHaveBeenCalledWith('材料合成');
    const subBrand = screen.getByRole('group', { name: '子品牌' });
    fireEvent.click(within(subBrand).getByRole('radio', { name: /Series 2/ }));
    fireEvent.click(within(subBrand).getByRole('radio', { name: /全部子品牌/ }));
    expect(props.onSubBrandChange.mock.calls).toEqual([['Fixture Brand A', 'Series 2'], ['Fixture Brand A', null]]);

    const twoBrands = { ...brand, options: brand.options.map((item) => ({ ...item, selected: true })) };
    rerender(<ProductFacetSidebar facets={[category, twoBrands]} {...props} />);
    expect(screen.queryByRole('group', { name: '子品牌' })).toBeNull();
  });

  it('renders the inferred hint and keeps mobile options and controls at least 44px high', () => {
    render(<ProductFacetSidebar
      mobile
      facets={[hostGroup]}
      resolvedContext={{ mode: 'inferred', category: '一抗', profileKey: '一抗', profileLabel: '一抗' }}
      {...handlers()}
    />);
    expect(screen.getByText('已按当前结果自动加载 · 一抗').classList.contains('text-[11px]')).toBe(true);
    expect(screen.getByRole('checkbox', { name: /Host 14/ }).closest('label')?.classList.contains('min-h-[44px]')).toBe(true);
    expect(screen.getByRole('searchbox').classList.contains('min-h-[44px]')).toBe(true);
    expect(screen.getByRole('button', { name: /展开更多/ }).classList.contains('min-h-[44px]')).toBe(true);
  });

  it('submits custom purity bounds and ranges and validates invalid values', () => {
    const props = { ...handlers(), onApplyPurityRange: vi.fn() };
    const purityGroup: FacetGroup = {
      key: 'purity',
      kind: 'purity',
      label: '纯度与级别',
      mode: 'multi',
      defaultVisibleCount: 8,
      options: [option('≥99%', 10), option('≥95%', 20)],
    };
    const { rerender } = render(<ProductFacetSidebar facets={[purityGroup]} {...props} />);
    const group = screen.getByRole('group', { name: /纯度与级别/ });
    const minInput = within(group).getByRole('spinbutton', { name: '最低纯度' });
    const maxInput = within(group).getByRole('spinbutton', { name: '最高纯度' });
    const submit = within(group).getByRole('button', { name: '确定' });

    fireEvent.change(minInput, { target: { value: '85' } });
    fireEvent.change(maxInput, { target: { value: '90' } });
    fireEvent.click(submit);
    expect(props.onApplyPurityRange).toHaveBeenCalledWith('85%-90%');

    fireEvent.change(minInput, { target: { value: '96' } });
    fireEvent.change(maxInput, { target: { value: '' } });
    fireEvent.click(submit);
    expect(props.onApplyPurityRange).toHaveBeenCalledWith('≥96%');

    fireEvent.change(minInput, { target: { value: '120' } });
    fireEvent.click(submit);
    expect(within(group).getByRole('status').textContent).toBe('请输入 0–100 之间的纯度');
    expect(props.onApplyPurityRange).toHaveBeenCalledTimes(2);

    rerender(<ProductFacetSidebar mobile facets={[purityGroup]} {...props} />);
    expect(within(screen.getByRole('group', { name: /纯度与级别/ })).getByRole('button', { name: '确定' }).classList.contains('min-h-[44px]')).toBe(true);
  });
});
