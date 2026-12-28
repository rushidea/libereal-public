import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  transientEntry: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/prisma', () => ({
  prisma: { transientEntry: mocks.transientEntry },
}));

import {
  DEFAULT_CALCULATOR_ORDER,
  clampCalculatorScrollY,
  isCustomCalculatorOrder,
  moveCalculatorInOrder,
  normalizeCalculatorOrder,
  reorderCalculatorList,
  sanitizeCalculatorPreferences,
} from '@/lib/calculator-preferences';
import * as prefsRoute from '@/app/api/user/calculator-preferences/route';

describe('calculator preferences pure helpers', () => {
  it('dedupes valid types and appends missing defaults', () => {
    const normalized = normalizeCalculatorOrder([
      'lab-timer',
      'invalid-id',
      'centrifuge',
      'lab-timer',
      123,
    ]);
    expect(normalized.slice(0, 2)).toEqual(['lab-timer', 'centrifuge']);
    expect(normalized).toHaveLength(DEFAULT_CALCULATOR_ORDER.length);
    expect(new Set(normalized).size).toBe(DEFAULT_CALCULATOR_ORDER.length);
    expect(isCustomCalculatorOrder(normalized)).toBe(true);
    expect(isCustomCalculatorOrder(DEFAULT_CALCULATOR_ORDER)).toBe(false);
  });

  it('supports up, down, top, and drag reorder operations', () => {
    const movedTop = moveCalculatorInOrder(DEFAULT_CALCULATOR_ORDER, 'centrifuge', 'top');
    expect(movedTop[0]).toBe('centrifuge');

    const movedDown = moveCalculatorInOrder(movedTop, 'centrifuge', 'down');
    expect(movedDown[1]).toBe('centrifuge');

    const movedUp = moveCalculatorInOrder(movedDown, 'centrifuge', 'up');
    expect(movedUp[0]).toBe('centrifuge');

    const reordered = reorderCalculatorList(DEFAULT_CALCULATOR_ORDER, 'elisa', 'dilution');
    expect(reordered[0]).toBe('elisa');
    expect(reordered[1]).toBe('dilution');
  });

  it('sanitizes fields and clamps scroll offsets', () => {
    expect(clampCalculatorScrollY(-40)).toBe(0);
    expect(clampCalculatorScrollY(999999)).toBe(10000);
    expect(clampCalculatorScrollY(345.6)).toBe(346);
    expect(clampCalculatorScrollY('bad')).toBeNull();

    const sanitized = sanitizeCalculatorPreferences({
      order: ['pcr-mastermix'],
      lastUsed: 'centrifuge',
      lastGroup: 'molecular',
      lastScrollY: 420.4,
      updatedAt: '2026-12-28T00:00:00.000Z',
    });
    expect(sanitized.order[0]).toBe('pcr-mastermix');
    expect(sanitized.order).toHaveLength(DEFAULT_CALCULATOR_ORDER.length);
    expect(sanitized.lastUsed).toBe('centrifuge');
    expect(sanitized.lastGroup).toBe('molecular');
    expect(sanitized.lastScrollY).toBe(420);
  });
});

describe('/api/user/calculator-preferences', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: 'user-42' } });
    mocks.transientEntry.findUnique.mockResolvedValue(null);
    mocks.transientEntry.upsert.mockResolvedValue({});
  });

  it('rejects unauthenticated GET and PUT with 401', async () => {
    mocks.auth.mockResolvedValue(null);
    const getRes = await prefsRoute.GET();
    expect(getRes.status).toBe(401);

    const putRes = await prefsRoute.PUT(
      new NextRequest('http://localhost/api/user/calculator-preferences', {
        method: 'PUT',
        body: JSON.stringify({ lastUsed: 'centrifuge' }),
        headers: { 'content-type': 'application/json' },
      }),
    );
    expect(putRes.status).toBe(401);
  });

  it('rejects malformed PUT body with 400', async () => {
    const res = await prefsRoute.PUT(
      new NextRequest('http://localhost/api/user/calculator-preferences', {
        method: 'PUT',
        body: '["not-an-object"]',
        headers: { 'content-type': 'application/json' },
      }),
    );
    expect(res.status).toBe(400);
  });

  it('returns default preferences on GET when none saved yet', async () => {
    const res = await prefsRoute.GET();
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      hasSaved: boolean;
      preferences: { order: string[]; lastUsed: string | null; lastGroup: string };
    };
    expect(data.hasSaved).toBe(false);
    expect(data.preferences.order).toEqual(DEFAULT_CALCULATOR_ORDER);
    expect(data.preferences.lastUsed).toBeNull();
    expect(data.preferences.lastGroup).toBe('all');
    expect(mocks.transientEntry.findUnique).toHaveBeenCalledWith({
      where: { key: 'user-calc-prefs:user-42' },
      select: { value: true },
    });
  });

  it('merges custom order and position fields on PUT and supports resetOrder', async () => {
    mocks.transientEntry.findUnique.mockResolvedValue({
      value: JSON.stringify({
        order: ['lab-timer', ...DEFAULT_CALCULATOR_ORDER.filter((t) => t !== 'lab-timer')],
        lastUsed: 'lab-timer',
        lastGroup: 'bench',
        lastScrollY: 240,
        updatedAt: '2026-12-27T12:00:00.000Z',
      }),
    });

    const putRes = await prefsRoute.PUT(
      new NextRequest('http://localhost/api/user/calculator-preferences', {
        method: 'PUT',
        body: JSON.stringify({ lastUsed: 'centrifuge', lastScrollY: 512.8 }),
        headers: { 'content-type': 'application/json' },
      }),
    );
    expect(putRes.status).toBe(200);
    const updated = (await putRes.json()) as {
      preferences: { order: string[]; lastUsed: string; lastGroup: string; lastScrollY: number };
    };
    expect(updated.preferences.order[0]).toBe('lab-timer');
    expect(updated.preferences.lastUsed).toBe('centrifuge');
    expect(updated.preferences.lastGroup).toBe('bench');
    expect(updated.preferences.lastScrollY).toBe(513);

    const resetRes = await prefsRoute.PUT(
      new NextRequest('http://localhost/api/user/calculator-preferences', {
        method: 'PUT',
        body: JSON.stringify({ resetOrder: true }),
        headers: { 'content-type': 'application/json' },
      }),
    );
    expect(resetRes.status).toBe(200);
    const resetData = (await resetRes.json()) as {
      preferences: { order: string[]; lastUsed: string };
    };
    expect(resetData.preferences.order).toEqual(DEFAULT_CALCULATOR_ORDER);
    expect(resetData.preferences.lastUsed).toBe('lab-timer');
    expect(mocks.transientEntry.upsert).toHaveBeenCalledTimes(2);
  });
});
