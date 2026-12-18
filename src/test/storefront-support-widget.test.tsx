import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as supportGet, POST as supportPost } from '@/app/api/support/chat/route';
import KnocketWidget from '@/components/KnocketWidget';
import StorefrontSupportWidget from '@/components/StorefrontSupportWidget';
import {
  claimNextJob,
  completeJob,
  resetKnocketRelayForTest,
} from '@/lib/harness-tools/knocket-relay';

const { useSession, usePathname } = vi.hoisted(() => ({
  useSession: vi.fn(),
  usePathname: vi.fn(),
}));

vi.mock('next-auth/react', () => ({ useSession }));
vi.mock('next/navigation', () => ({ usePathname }));
vi.mock('next/script', () => ({
  default: ({ id, src, strategy }: { id: string; src: string; strategy: string }) =>
    createElement('script', { id, src, 'data-strategy': strategy }),
}));
vi.mock('@/data/serviceEmails', () => ({
  SERVICE_EMAILS: {
    support: 'support@libereal.cn',
    sales: 'sales@libereal.cn',
    legal: 'legal@libereal.cn',
  },
}));

function supportRequest(options: {
  method?: 'GET' | 'POST';
  body?: string;
  headers?: Record<string, string>;
} = {}) {
  const { method = 'POST', body, headers = {} } = options;
  return new NextRequest('https://staging.libereal.cn/api/support/chat', {
    method,
    body,
    headers: {
      host: 'staging.libereal.cn',
      'x-real-ip': '198.51.100.10',
      ...(body !== undefined ? { 'content-type': 'application/json', origin: 'https://staging.libereal.cn' } : {}),
      ...headers,
    },
  });
}

describe('/api/support/chat route', () => {
  beforeEach(() => {
    resetKnocketRelayForTest();
    vi.stubEnv('STOREFRONT_AI_SUPPORT_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_STOREFRONT_AI_SUPPORT_ENABLED', 'true');
  });

  afterEach(() => {
    resetKnocketRelayForTest();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('returns disabled status on GET and 404 on POST when feature flag is off', async () => {
    vi.stubEnv('STOREFRONT_AI_SUPPORT_ENABLED', 'false');
    vi.stubEnv('NEXT_PUBLIC_STOREFRONT_AI_SUPPORT_ENABLED', 'false');

    const getRes = await supportGet();
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ ok: true, enabled: false, online: false });

    const postRes = await supportPost(supportRequest({
      body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }),
    }));
    expect(postRes.status).toBe(404);
    expect((await postRes.json()).code).toBe('STOREFRONT_SUPPORT_DISABLED');
  });

  it('reports online worker state on GET and rejects cross-origin POST requests with 403', async () => {
    const offlineRes = await supportGet();
    expect(await offlineRes.json()).toEqual({ ok: true, enabled: true, online: false });

    await claimNextJob('worker-a', 'cn', 0, new AbortController().signal);
    const onlineRes = await supportGet();
    expect(await onlineRes.json()).toEqual({ ok: true, enabled: true, online: true });

    const crossOriginRes = await supportPost(supportRequest({
      headers: { origin: 'https://evil.example' },
      body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }),
    }));
    expect(crossOriginRes.status).toBe(403);
    expect((await crossOriginRes.json()).code).toBe('FORBIDDEN_ORIGIN');

    const crossSiteRes = await supportPost(supportRequest({
      headers: { 'sec-fetch-site': 'cross-site' },
      body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }),
    }));
    expect(crossSiteRes.status).toBe(403);
  });

  it('validates message bounds and enforces 12 req/min per-IP rate limiting', async () => {
    const emptyRes = await supportPost(supportRequest({
      body: JSON.stringify({ messages: [] }),
    }));
    expect(emptyRes.status).toBe(400);

    const lastAssistantRes = await supportPost(supportRequest({
      body: JSON.stringify({ messages: [{ role: 'assistant', content: 'Hi' }] }),
    }));
    expect(lastAssistantRes.status).toBe(400);

    for (let i = 0; i < 12; i++) {
      const res = await supportPost(supportRequest({
        headers: { 'x-real-ip': '198.51.100.11' },
        body: JSON.stringify({ messages: [{ role: 'user', content: `问题 ${i}` }] }),
      }));
      expect(res.status).toBe(200);
    }

    const limitedRes = await supportPost(supportRequest({
      headers: { 'x-real-ip': '198.51.100.11' },
      body: JSON.stringify({ messages: [{ role: 'user', content: '第 13 次' }] }),
    }));
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get('retry-after')).toBe('60');
    expect((await limitedRes.json()).code).toBe('RATE_LIMITED');
  });

  it('relays valid same-origin chat to Mac Harness and flags suggestHandoff on escalation or offline fallback', async () => {
    const offlinePost = await supportPost(supportRequest({
      body: JSON.stringify({ messages: [{ role: 'user', content: 'L267货期' }] }),
    }));
    expect(offlinePost.status).toBe(200);
    expect(await offlinePost.json()).toMatchObject({
      ok: true,
      status: 'offline_fallback',
      suggestHandoff: true,
    });

    const signal = new AbortController().signal;
    const waitClaim = claimNextJob('worker-a', 'cn', 1000, signal);
    const pendingAnswer = supportPost(supportRequest({
      body: JSON.stringify({ messages: [{ role: 'user', content: '我想问同仁L267的货期几天' }] }),
    }));
    const job = await waitClaim;
    expect(job).not.toBeNull();
    expect(
      completeJob('worker-a', 'cn', job!.jobId, job!.claimToken, {
        replyText: 'DOJINDO L267 预计货期为 1-2 天，参考价 1355 元。',
        status: 'answered',
      }).status,
    ).toBe(200);
    const answeredJson = await (await pendingAnswer).json();
    expect(answeredJson).toEqual({
      ok: true,
      replyText: 'DOJINDO L267 预计货期为 1-2 天,参考价 1355 元。',
      status: 'answered',
      suggestHandoff: false,
    });

    const waitEscalationClaim = claimNextJob('worker-a', 'cn', 1000, signal);
    const pendingEscalation = supportPost(supportRequest({
      body: JSON.stringify({ messages: [{ role: 'user', content: '我的订单 ORD-1 发货了吗' }] }),
    }));
    const escalationJob = await waitEscalationClaim;
    expect(
      completeJob('worker-a', 'cn', escalationJob!.jobId, escalationJob!.claimToken, {
        replyText: '请联系人工专员协助核查订单。',
        status: 'escalated',
      }).status,
    ).toBe(200);
    expect(await (await pendingEscalation).json()).toEqual({
      ok: true,
      replyText: '请联系人工专员协助核查订单。',
      status: 'escalated',
      suggestHandoff: true,
    });
  });
});

describe('StorefrontSupportWidget & KnocketWidget integration', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_KNOCKET_IDENTIFIER', 'synthetic-knocket-id');
    useSession.mockReturnValue({ status: 'unauthenticated', data: null });
    usePathname.mockReturnValue('/products/L267');
  });

  afterEach(() => {
    cleanup();
    delete window.contactWidget;
    delete window.ContactWidgetOnReady;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('does not render storefront AI launcher when NEXT_PUBLIC_STOREFRONT_AI_SUPPORT_ENABLED is not true', () => {
    vi.stubEnv('NEXT_PUBLIC_STOREFRONT_AI_SUPPORT_ENABLED', 'false');
    const hideFloat = vi.fn();
    window.contactWidget = { identify: vi.fn(), hideFloat };

    render(createElement(KnocketWidget));
    expect(screen.queryByRole('button', { name: '打开在线客服' })).toBeNull();
    expect(hideFloat).not.toHaveBeenCalled();
  });

  it('hides Knocket float on storefront, opens AI chat, relays questions, and hands off to Knocket', async () => {
    vi.stubEnv('NEXT_PUBLIC_STOREFRONT_AI_SUPPORT_ENABLED', 'true');
    const hideFloat = vi.fn();
    const open = vi.fn();
    const openFloat = vi.fn();
    const identify = vi.fn();
    window.contactWidget = { identify, hideFloat, open, openFloat };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        ok: true,
        replyText: 'DOJINDO L267 货期 1-2 天，参考价 1355 元。',
        status: 'answered',
        suggestHandoff: false,
      }),
    );

    const view = render(createElement(KnocketWidget));
    expect(hideFloat).toHaveBeenCalled();

    const launcher = screen.getByRole('button', { name: '打开在线客服' });
    fireEvent.click(launcher);
    expect(screen.getByRole('dialog', { name: 'LIBEREAL 智能客服' })).toBeTruthy();

    const input = screen.getByLabelText('输入咨询内容');
    fireEvent.change(input, { target: { value: 'L267 货期几天？' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => {
      expect(screen.getByText('DOJINDO L267 货期 1-2 天，参考价 1355 元。')).toBeTruthy();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/support/chat',
      expect.objectContaining({
        method: 'POST',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: '转人工' }));
    expect(openFloat).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'LIBEREAL 智能客服' })).toBeNull();

    // Admin routes suppress the storefront AI widget cleanly
    usePathname.mockReturnValue('/admin/orders');
    view.rerender(createElement(KnocketWidget));
    expect(screen.queryByRole('button', { name: '打开在线客服' })).toBeNull();
  });

  it('shows inline handoff suggestion when response requests human support and mailto fallback if Knocket unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        ok: true,
        replyText: '为您转接售后专员跟进。',
        status: 'escalated',
        suggestHandoff: true,
      }),
    );

    render(
      createElement(StorefrontSupportWidget, {
        knocketAvailable: false,
        onOpenHumanChat: () => false,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: '打开在线客服' }));
    fireEvent.click(screen.getByRole('button', { name: '官网下单支持哪些付款方式？' }));

    await waitFor(() => {
      expect(screen.getByText('为您转接售后专员跟进。')).toBeTruthy();
    });

    const inlineHandoff = screen.getByRole('button', { name: '联系人工客服' });
    fireEvent.click(inlineHandoff);
    expect(screen.getByText('发送邮件至 support@libereal.cn')).toBeTruthy();
  });
});
