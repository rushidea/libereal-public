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

it('shows the long-term label and preserves the finite date on catalog cards', () => {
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
  expect(within(openEnded).getByText('长期有效（售完即止）')).toBeInTheDocument();
  expect(openEnded).not.toHaveTextContent(/2099|活动至/);
  expect(within(finite).getByText(`活动至 ${new Date(endDate).toLocaleDateString('zh-CN')}`)).toBeInTheDocument();
  expect(invalid).not.toHaveTextContent(/活动至|长期有效/);
});
