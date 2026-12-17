import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    userCreatedRecipe: {
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
    },
  },
}));

import { GET } from '@/app/api/user/recipes/public/route';

const sampleRow = {
  id: 'recipe-1',
  type: 'protocol',
  name: 'WB 洗脱缓冲液优化',
  description: '匿名公开科研经验',
  content: JSON.stringify({ category: 'WB', difficulty: '基础', steps: [] }),
  createdAt: new Date('2026-12-17T00:00:00.000Z'),
  updatedAt: new Date('2026-12-17T00:00:00.000Z'),
  user: {
    name: '张三',
    wechatNickname: '实验室小张',
    displayAvatarUrl: 'https://example.invalid/avatar.png',
  },
};

describe('GET /api/user/recipes/public contributor anonymization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findFirst.mockResolvedValue(sampleRow);
    mocks.findMany.mockResolvedValue([sampleRow]);
  });

  it('strips contributor PII from single approved recipe detail response', async () => {
    const req = new NextRequest('https://libereal.cn/api/user/recipes/public?id=recipe-1&type=protocol');
    const res = await GET(req);
    expect(res.status).toBe(200);

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: 'recipe-1', status: 'approved', ownerScope: 'personal' },
    });
    const body = await res.json();
    expect(body.recipe).toMatchObject({
      id: 'recipe-1',
      authorName: null,
      wechatNickname: null,
      displayAvatarUrl: null,
    });
    const raw = JSON.stringify(body);
    expect(raw).not.toContain('张三');
    expect(raw).not.toContain('实验室小张');
    expect(raw).not.toContain('avatar.png');
  });

  it('strips contributor PII from public recipes list response', async () => {
    const req = new NextRequest('https://libereal.cn/api/user/recipes/public');
    const res = await GET(req);
    expect(res.status).toBe(200);

    expect(mocks.findMany).toHaveBeenCalledWith({
      where: { status: 'approved', ownerScope: 'personal' },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
    const body = await res.json();
    expect(body.recipes).toHaveLength(1);
    expect(body.recipes[0]).toMatchObject({
      id: 'recipe-1',
      authorName: null,
      wechatNickname: null,
      displayAvatarUrl: null,
    });
    const raw = JSON.stringify(body);
    expect(raw).not.toContain('张三');
    expect(raw).not.toContain('实验室小张');
    expect(raw).not.toContain('avatar.png');
  });
});
