import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CDMarkerTable from '@/components/support/CDMarkerTable';
import { CD_MARKERS } from '@/data/cd-markers';

describe('CDMarkerTable pagination', () => {
  it('renders only 30 markers per page and navigates pages cleanly', () => {
    render(<CDMarkerTable searchQuery="" />);

    expect(CD_MARKERS.length).toBeGreaterThan(30);
    expect(screen.getByText(new RegExp(`第 1–30 条，共 ${CD_MARKERS.length} 条`))).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(30);

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(screen.getByText(new RegExp(`第 31–${Math.min(60, CD_MARKERS.length)} 条`))).toBeInTheDocument();
  });

  it('filters by search query and resets safely to page 1', () => {
    const { rerender } = render(<CDMarkerTable searchQuery="" />);
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));

    rerender(<CDMarkerTable searchQuery="CD4" />);
    expect(screen.getByText(/第 1–/)).toBeInTheDocument();
    expect(screen.getAllByText('CD4').length).toBeGreaterThan(0);
  });
});
