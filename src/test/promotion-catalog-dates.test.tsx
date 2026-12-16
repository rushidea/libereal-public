import { cleanup, render, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import PromotionCatalogClient, { type PromotionCatalogCard } from '@/components/promotions/PromotionCatalogClient';
import { isOpenEndedPromotionEnd } from '@/lib/promotion-dates';

afterEach(cleanup);

it.each([
  ['2098-12-31T23:59:59.999Z', false],
  ['2099-01-01T07:59:59.999+08:00', false],
  ['2099-01-01T08:00:00.000+08:00', true],
  [new Date('2100-01-01T00:00:00.000Z'), true],
  ['invalid', false],
  [null, false],
] as const)('classifies %s using the UTC year', (value, expected) => {
  expect(isOpenEndedPromotionEnd(value)).toBe(expected);
});

it('shows the sell-through label and preserves the finite date on catalog cards', () => {
  const base: PromotionCatalogCard = {
    path: '/promotions/sample', title: 'Sample offer', description: 'Sample details', image: '/sample.png', imageAlt: '',
    tone: '', action: '查看活动', group: 'reagents', brand: 'Sample', label: 'Sample label', activityTypes: [], scenes: [],
    status: '进行中', condition: 'Sample condition', offer: 'Sample benefit', productCount: null, endsAt: null,
  };
  const endDate = '2030-06-07T12:00:00.000Z';
  const { getAllByRole } = render(<PromotionCatalogClient cards={[
    { ...base, endsAt: '2099-12-31T23:59:59.000Z' },
    { ...base, path: '/promotions/finite', endsAt: endDate },
    { ...base, path: '/promotions/no-date', endsAt: 'invalid' },
  ]} />);
  const [openEnded, finite, invalid] = getAllByRole('article');
  expect(within(openEnded).getByText('售完即止')).toBeInTheDocument();
  expect(openEnded).not.toHaveTextContent(/2099|活动至/);
  expect(within(finite).getByText(`活动至 ${new Date(endDate).toLocaleDateString('zh-CN')}`)).toBeInTheDocument();
  expect(invalid).not.toHaveTextContent(/活动至|售完即止/);
});

it('uses supplied category links, packs and brand names and sends the search to the featured hub', () => {
  const { getByRole } = render(<PromotionCatalogClient
    cards={[]}
    featuredHub={{
      key: 'synth',
      title: '合成促销专区',
      description: '合成活动介绍',
      href: '/promotions/synth-hub',
      brands: [{ name: 'SYNTH-BRAND-A', label: '示例品牌甲' }, { name: 'SYNTH-BRAND-B' }],
    }}
    categoryCards={[
      { title: '试剂', description: '合成试剂', image: '/synth-reagents.png', imageAlt: '示例试剂图', href: '/promotions/synth-hub?domain=reagents' },
      { title: '耗材', description: '合成耗材', image: '/synth-consumables.png', imageAlt: '示例耗材图', href: '/promotions/synth-hub?domain=culture' },
      { title: '仪器', description: '合成仪器', image: '/synth-equipment.png', imageAlt: '示例仪器图', href: '/promotions/synth-hub?domain=equipment' },
    ]}
  />);
  const hub = within(getByRole('region', { name: '合成促销专区' }));
  expect(hub.getByRole('search', { name: '搜索促销商品' })).toHaveAttribute('action', '/promotions/synth-hub');
  expect(hub.getByRole('textbox', { name: '搜索货号或品名' })).toHaveAttribute('name', 'q');
  const brandLink = hub.getByRole('link', { name: '示例品牌甲' });
  expect(new URL((brandLink as HTMLAnchorElement).href).searchParams.get('brand')).toBe('示例品牌甲');
  expect(hub.getByRole('link', { name: 'SYNTH-BRAND-B' })).toHaveAttribute('href', '/promotions/synth-hub?brand=SYNTH-BRAND-B');
  expect(hub.getByRole('link', { name: /合成试剂/ })).toHaveAttribute('href', '/promotions/synth-hub?domain=reagents');
  expect(hub.getByRole('img', { name: '示例仪器图' })).toBeInTheDocument();
});
