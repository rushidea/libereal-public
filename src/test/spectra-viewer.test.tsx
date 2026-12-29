import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SpectrumViewer from '@/components/spectra/SpectrumViewer';
import {
  DEFAULT_SELECTED_DYE_IDS,
  fluorescenceDyes,
  getSavedDyeSets,
} from '@/data/fluorescenceDyes';
import { checkDyeCompatibility, instruments } from '@/data/instruments';

function mockMatchMedia(matches = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('SpectrumViewer & fluorescence data', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    mockMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('selects BV421, CFSE, AF594, and APC-Cy7 by default and resolves all four as compatible on BD LSRFortessa', () => {
    expect(DEFAULT_SELECTED_DYE_IDS).toEqual(['bfluor450', 'cfse', 'af594', 'apc-cy7']);

    const fortessa = instruments.find((i) => i.id === 'bd_lsrfortessa')!;
    for (const id of DEFAULT_SELECTED_DYE_IDS) {
      const dye = fluorescenceDyes.find((d) => d.id === id);
      expect(dye).toBeDefined();
      const compat = checkDyeCompatibility(dye!, fortessa);
      expect(compat.laserCompatible).toBe(true);
      expect(compat.filterCompatible).toBe(true);
      expect(compat.matchingFilters.length).toBeGreaterThan(0);
    }

    const af594 = fluorescenceDyes.find((d) => d.id === 'af594')!;
    expect(checkDyeCompatibility(af594, fortessa).matchingFilters[0]?.name).toBe('YG610');

    render(<SpectrumViewer />);
    expect(screen.getByText('已选染料 (4/8)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除 BV421' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除 CFSE' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除 AF594' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除 APC-Cy7' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '恢复默认' })).not.toBeInTheDocument();
    expect(screen.queryByText('不兼容')).not.toBeInTheDocument();
  });

  it('normalizes legacy cf绿 dye id to cfse when loading saved dye sets', () => {
    localStorage.setItem(
      'libereal_fluorescence_saved',
      JSON.stringify([
        {
          id: 'ds_legacy',
          name: 'Legacy Set',
          dyeIds: ['bfluor450', 'cf绿', 'cfse', 'af594'],
          createdAt: Date.now(),
        },
      ])
    );

    const sets = getSavedDyeSets();
    expect(sets).toHaveLength(1);
    expect(sets[0].dyeIds).toEqual(['bfluor450', 'cfse', 'af594']);
  });

  it('clears selection to empty state and restores all four default dyes', () => {
    render(<SpectrumViewer />);

    fireEvent.click(screen.getByRole('button', { name: '清空' }));
    expect(screen.getByText('当前未选择染料，请从下方点选染料查看光谱')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '恢复默认四色' }));
    expect(screen.getByText('已选染料 (4/8)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除 BV421' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除 CFSE' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除 AF594' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除 APC-Cy7' })).toBeInTheDocument();
  });

  it('flags BV421 and AF594 as incompatible on BD FACSCalibur while keeping CFSE compatible', () => {
    render(<SpectrumViewer />);

    const select = screen.getByRole('combobox', { name: '选择流式细胞仪型号' });
    fireEvent.change(select, { target: { value: 'bd_facscalibur' } });

    const bv421Pill = screen.getByRole('button', { name: '移除 BV421' }).parentElement!;
    const cfsePill = screen.getByRole('button', { name: '移除 CFSE' }).parentElement!;
    const af594Pill = screen.getByRole('button', { name: '移除 AF594' }).parentElement!;

    expect(within(bv421Pill).getByText('不兼容')).toBeInTheDocument();
    expect(within(af594Pill).getByText('不兼容')).toBeInTheDocument();
    expect(within(cfsePill).queryByText('不兼容')).not.toBeInTheDocument();
    expect(within(cfsePill).getByText('FL1')).toBeInTheDocument();
  });

  it('filters dyes by keyword, wavelength, and compatibility toggle', () => {
    render(<SpectrumViewer />);

    const search = screen.getByRole('searchbox', { name: '搜索荧光染料' });
    const selector = within(search.closest('.space-y-4') as HTMLElement);

    fireEvent.change(search, { target: { value: 'AF594' } });
    expect(selector.getByRole('button', { name: /AF594/i })).toBeInTheDocument();
    expect(selector.queryByRole('button', { name: /CFSE/i })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: '521' } });
    expect(selector.getByRole('button', { name: /CFSE/i })).toBeInTheDocument();
    expect(selector.queryByRole('button', { name: /AF594/i })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(screen.getByRole('combobox', { name: '选择流式细胞仪型号' }), {
      target: { value: 'bd_facscalibur' },
    });
    const compatToggle = selector.getByRole('button', { name: '仅看兼容染料' });
    fireEvent.click(compatToggle);
    expect(compatToggle).toHaveAttribute('aria-pressed', 'true');
    expect(selector.getByRole('button', { name: /CFSE/i })).toBeInTheDocument();
    expect(selector.queryByRole('button', { name: /BV421/i })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'NONEXISTENT_DYE_XYZ' } });
    expect(selector.getByText('未找到匹配的染料')).toBeInTheDocument();
    fireEvent.click(selector.getByRole('button', { name: '重置筛选' }));
    expect(compatToggle).toHaveAttribute('aria-pressed', 'false');
    expect(search).toHaveValue('');
  });

  it('toggles chart display layers via aria-pressed buttons', () => {
    render(<SpectrumViewer />);

    for (const label of ['激发曲线', '发射曲线', '激光线', '滤光片']) {
      const btn = screen.getByRole('button', { name: label });
      expect(btn).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(btn);
      expect(btn).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(btn);
      expect(btn).toHaveAttribute('aria-pressed', 'true');
    }
  });

  it('saves, loads, deletes dye sets and closes modals on Escape', () => {
    render(<SpectrumViewer />);

    fireEvent.click(screen.getByRole('button', { name: '保存当前组合' }));
    const saveDialog = screen.getByRole('dialog', { name: '保存荧光组合' });
    const input = within(saveDialog).getByLabelText('组合名称');
    fireEvent.change(input, { target: { value: '默认四色面板' } });
    fireEvent.click(within(saveDialog).getByRole('button', { name: '保存' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '清空' }));
    expect(screen.getByText('当前未选择染料，请从下方点选染料查看光谱')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '我的组合' }));
    const loadDialog = screen.getByRole('dialog', { name: '我的荧光组合' });
    expect(within(loadDialog).getByText('默认四色面板')).toBeInTheDocument();
    fireEvent.click(within(loadDialog).getByRole('button', { name: '加载 默认四色面板' }));
    expect(screen.getByText('已选染料 (4/8)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '我的组合' }));
    const reopenDialog = screen.getByRole('dialog', { name: '我的荧光组合' });
    fireEvent.click(within(reopenDialog).getByRole('button', { name: '删除 默认四色面板' }));
    expect(within(reopenDialog).getByText('暂无保存的组合')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
