import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import Logo from '@/components/Logo';

const EXPECTED_SRC = '/brand/libereal-lockup-zh-dark.svg';

afterEach(() => {
  cleanup();
});

describe('Footer Logo', () => {
  it('renders the versioned-path vector dark lockup SVG and forwards className', () => {
    render(<Logo className="mx-auto h-16 w-16" />);

    const img = screen.getByRole('img', { name: 'LIBEREAL logo' });
    expect(img).toHaveAttribute('src', EXPECTED_SRC);
    expect(img).toHaveAttribute('width', '80');
    expect(img).toHaveAttribute('height', '80');
    expect(img).toHaveClass('mx-auto', 'h-16', 'w-16');
  });

  it('points to an existing SVG asset under public/brand', () => {
    const svgPath = join(process.cwd(), 'public', EXPECTED_SRC.replace(/^\//, ''));
    const svg = readFileSync(svgPath, 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
  });
});
