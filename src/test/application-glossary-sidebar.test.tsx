import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProductFacetSidebar from '@/components/catalog/ProductFacetSidebar';
import {
  APPLICATION_GLOSSARY,
  APPLICATION_GLOSSARY_GROUPS,
  getApplicationGlossaryEntry,
  matchesApplicationSearch,
} from '@/lib/application-glossary';
import {
  APPLICATION_PARENT_CHILDREN,
  expandApplicationQueryTokens,
  expandCanonicalApplicationFilterValues,
  normalizeApplicationToken,
  splitApplicationValues,
  type FacetGroup,
  type FacetOption,
} from '@/lib/product-facet-profiles';

afterEach(cleanup);

function makeOption(value: string, count: number, selected = false): FacetOption {
  return { value, label: value, count, selected };
}

const applicationFacet: FacetGroup = {
  key: 'application',
  kind: 'application',
  label: '实验应用',
  mode: 'multi',
  defaultVisibleCount: 8,
  options: [
    makeOption('WB', 120),
    makeOption('IHC-P', 90),
    makeOption('IHC-Fr', 45),
    makeOption('IHC', 110),
    makeOption('IF/ICC', 88, true),
    makeOption('Flow Cytometry', 76),
    makeOption('ELISA', 64),
    makeOption('IP', 52),
    makeOption('Simple Western', 31),
    makeOption('ChIP', 29),
    makeOption('ChIP-seq', 18),
    makeOption('CUT&RUN', 15),
    makeOption('CUT&Tag', 12),
    makeOption('eCLIP', 7),
  ],
};

const handlers = () => ({
  onToggle: vi.fn(),
  onCategoryChange: vi.fn(),
  onSubBrandChange: vi.fn(),
});

describe('unified application standard & glossary data', () => {
  it.each([
    'IF',
    'ICC/IF',
    'ICC',
    'Immunofluorescence',
    'Immunofluorescence (Immunocytochemistry)',
    'Immunocytochemistry/Immunofluorescence',
    'Immunofluorescence (Frozen)',
    'Immunocytochemistry',
    'Fluorescence Microscopy',
  ])('normalizes %s to IF/ICC', (raw) => {
    expect(normalizeApplicationToken(raw)).toBe('IF/ICC');
  });

  it('maps IHC Leica Bond and IHC-DISCOVERY to IHC-P', () => {
    expect(normalizeApplicationToken('IHC Leica Bond')).toBe('IHC-P');
    expect(normalizeApplicationToken('IHC-DISCOVERY')).toBe('IHC-P');
  });

  it('accepts eCLIP and excludes SDS-PAGE', () => {
    expect(normalizeApplicationToken('eCLIP')).toBe('eCLIP');
    expect(normalizeApplicationToken('SDS-PAGE')).toBeNull();
    expect(normalizeApplicationToken('sds-page')).toBeNull();
    expect(splitApplicationValues(['eCLIP', 'SDS-PAGE', 'IF', 'ICC/IF'])).toEqual(['eCLIP', 'IF/ICC']);
  });

  it('expands IHC downward without expanding IHC-P or IHC-Fr upward', () => {
    expect(APPLICATION_PARENT_CHILDREN).toEqual({ IHC: ['IHC-P', 'IHC-Fr'] });
    expect(expandCanonicalApplicationFilterValues('IHC')).toEqual(['IHC', 'IHC-P', 'IHC-Fr']);
    expect(expandCanonicalApplicationFilterValues('ihc')).toEqual(['IHC', 'IHC-P', 'IHC-Fr']);
    expect(expandCanonicalApplicationFilterValues('IHC-P')).toEqual(['IHC-P']);
    expect(expandCanonicalApplicationFilterValues('IHC-Fr')).toEqual(['IHC-Fr']);
    const expandedQuery = expandApplicationQueryTokens('IHC');
    expect(expandedQuery).toEqual(expect.arrayContaining(['IHC', 'IHC-P', 'IHC-Fr', 'IHC Leica Bond', 'IHC-DISCOVERY']));
  });

  it('covers all 20 primary standards plus long-tail codes across the 5 groups', () => {
    const codes = new Set(APPLICATION_GLOSSARY.map((entry) => entry.code));
    const expected = [
      'WB', 'IP', 'IHC-P', 'IF/ICC', 'Flow Cytometry', 'ELISA', 'IHC', 'Simple Western',
      'ChIP', 'IHC-Fr', 'CUT&RUN', 'ChIP-seq', 'Dot Blot', 'mIHC', 'CUT&Tag', 'eCLIP',
      'Single Cell Analysis', 'Peptide Array', 'Functional Studies', 'Mass Spectrometry',
      'FRET', 'LFA', 'RIA', 'IMC', 'SPR', 'EM',
    ];
    for (const code of expected) {
      expect(codes.has(code)).toBe(true);
    }
    expect(APPLICATION_GLOSSARY_GROUPS).toEqual([
      '免疫印迹', '免疫组化与荧光', '流式细胞术', '免疫沉淀与表观遗传', '其他常用应用',
    ]);
    expect(getApplicationGlossaryEntry('ICC/IF')?.code).toBe('IF/ICC');
    expect(getApplicationGlossaryEntry('FACS')?.code).toBe('Flow Cytometry');
  });

  it('matches Chinese terms and vendor aliases in application search', () => {
    expect(matchesApplicationSearch('Flow Cytometry', 'Flow Cytometry', '流式')).toBe(true);
    expect(matchesApplicationSearch('Flow Cytometry', 'Flow Cytometry', 'FACS')).toBe(true);
    expect(matchesApplicationSearch('IHC-P', 'IHC-P', '石蜡')).toBe(true);
    expect(matchesApplicationSearch('IF/ICC', 'IF/ICC', '免疫荧光')).toBe(true);
    expect(matchesApplicationSearch('WB', 'WB', '流式')).toBe(false);
  });
});

describe('ProductFacetSidebar application glossary UX', () => {
  it('filters application options by Chinese terms and vendor aliases while preserving checked rows', () => {
    render(<ProductFacetSidebar facets={[applicationFacet]} {...handlers()} />);
    const group = screen.getByRole('group', { name: /实验应用/ });
    const search = within(group).getByRole('searchbox', { name: '搜索实验应用' });
    expect(search).toHaveAttribute('placeholder', '搜缩写/中文，如 流式、石蜡、FACS');

    fireEvent.change(search, { target: { value: '流式' } });
    expect(within(group).getByText('Flow Cytometry')).toBeVisible();
    expect(within(group).getByRole('checkbox', { name: /IF\/ICC/ })).toBeChecked();

    fireEvent.change(search, { target: { value: 'FACS' } });
    expect(within(group).getByText('Flow Cytometry')).toBeVisible();

    fireEvent.change(search, { target: { value: '石蜡' } });
    expect(within(group).getByText('IHC-P')).toBeVisible();
    expect(within(group).queryByText('Flow Cytometry')).toBeNull();

    fireEvent.change(search, { target: { value: '免疫荧光' } });
    expect(within(group).getByText('IF/ICC')).toBeVisible();
  });

  it('shows desktop hover/focus tooltip and dismisses it on leave, blur, or Escape', () => {
    render(<ProductFacetSidebar facets={[applicationFacet]} {...handlers()} />);
    const group = screen.getByRole('group', { name: /实验应用/ });
    const wbInput = within(group).getByRole('checkbox', { name: /WB/ });
    const wbLabel = wbInput.closest('label')!;

    fireEvent.mouseEnter(wbLabel);
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('WB');
    expect(tooltip).toHaveTextContent('蛋白质免疫印迹');
    expect(tooltip).toHaveTextContent('Western Blot');
    expect(wbInput).toHaveAttribute('aria-describedby', tooltip.id);

    fireEvent.mouseLeave(wbLabel);
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.focus(wbInput);
    expect(screen.getByRole('tooltip')).toHaveTextContent('WB');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.focus(wbInput);
    expect(screen.getByRole('tooltip')).toBeVisible();
    fireEvent.blur(wbInput);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens the glossary dialog, searches, toggles an active option, avoids inventory counts, and closes cleanly', () => {
    const props = handlers();
    render(<ProductFacetSidebar facets={[applicationFacet]} {...props} />);
    const trigger = screen.getByRole('button', { name: /缩略语说明/ });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: '实验应用缩略语说明' });
    expect(dialog).toBeVisible();
    expect(dialog.textContent).not.toMatch(/共\s*\d+\s*项|\d+\s*项说明|font-semibold|font-bold/);
    expect(dialog.innerHTML).not.toMatch(/font-semibold|font-bold/);

    const dialogSearch = within(dialog).getByRole('searchbox', { name: '搜索实验应用缩略语' });
    fireEvent.change(dialogSearch, { target: { value: '石蜡' } });
    expect(within(dialog).getByText('IHC-P')).toBeVisible();
    expect(within(dialog).queryByText('Flow Cytometry')).toBeNull();

    const ihcPRow = within(dialog).getByText('IHC-P').closest('li')!;
    fireEvent.click(within(ihcPRow).getByRole('button', { name: '勾选' }));
    expect(props.onToggle).toHaveBeenCalledWith('application', 'IHC-P');

    // Read-only entry not in current facet options has no toggle button.
    fireEvent.change(dialogSearch, { target: { value: 'FRET' } });
    const fretRow = within(dialog).getByText('FRET').closest('li')!;
    expect(within(fretRow).queryByRole('button')).toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(trigger);
    const reopened = screen.getByRole('dialog', { name: '实验应用缩略语说明' });
    fireEvent.click(within(reopened).getByRole('button', { name: '关闭说明' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps mobile trigger and close button at least 44px high and disables hover tooltips on mobile', () => {
    render(<ProductFacetSidebar mobile facets={[applicationFacet]} {...handlers()} />);
    const trigger = screen.getByRole('button', { name: /缩略语说明/ });
    expect(trigger).toHaveClass('min-h-[44px]');

    const wbLabel = screen.getByRole('checkbox', { name: /WB/ }).closest('label')!;
    fireEvent.mouseEnter(wbLabel);
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: '实验应用缩略语说明' });
    expect(within(dialog).getByRole('button', { name: '关闭说明' })).toHaveClass('min-h-[44px]');
  });
});
