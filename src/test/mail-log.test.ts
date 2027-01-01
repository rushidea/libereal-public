// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { sendAdminOperationalEmail, sendMail, sendPasswordResetEmail } from '@/lib/mail';
import { buildSafeBodyPreview, redactMailText } from '@/lib/mail-log';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

describe('system email delivery logging', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => { clearAllTables(getTestDb()); });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('persists Resend receipt id, httpStatus, latencyMs, and lowercase recipientSearch', async () => {
    vi.stubEnv('EMAIL_PROVIDER', 'resend');
    vi.stubEnv('RESEND_API_KEY', 're_test_key_12345678');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 're_msg_123' }), { status: 200 }),
    ));

    const result = await sendMail({
      to: ['Alice@Example.COM', 'bob@example.com'],
      subject: 'LIBEREAL · 报价通知',
      text: '您的询价单已收到报价',
      trace: {
        eventType: 'quote.published',
        triggerMode: 'worker_task',
        targetType: 'Quote',
        targetId: 'quote-001',
        taskId: 'task-001',
        actorEmail: 'admin@libereal.cn',
      },
    });

    expect(result).toEqual({
      ok: true,
      provider: 'resend',
      providerMessageId: 're_msg_123',
    });

    const rows = await prisma.emailDeliveryLog.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      eventType: 'quote.published',
      channel: 'system',
      triggerMode: 'worker_task',
      provider: 'resend',
      status: 'accepted',
      recipientSearch: 'alice@example.com,bob@example.com',
      subject: 'LIBEREAL · 报价通知',
      targetType: 'Quote',
      targetId: 'quote-001',
      taskId: 'task-001',
      actorEmail: 'admin@libereal.cn',
      providerMessageId: 're_msg_123',
      httpStatus: 200,
      isSensitive: false,
    });
    expect(rows[0].latencyMs).toBeGreaterThanOrEqual(0);
    expect(JSON.parse(rows[0].recipients)).toEqual(['Alice@Example.COM', 'bob@example.com']);
  });

  it('never stores raw password reset tokens or OTP codes for sensitive events', async () => {
    vi.stubEnv('EMAIL_PROVIDER', 'console');
    vi.spyOn(console, 'info').mockImplementation(() => undefined);

    const secretToken = 'a'.repeat(64);
    await sendPasswordResetEmail('user@example.com', secretToken, {
      targetType: 'User',
      targetId: 'user-1',
      metadata: { token: secretToken, safeLabel: 'ok' },
    });
    await sendMail({
      to: 'reg@example.com',
      subject: 'LIBEREAL · 注册邮箱验证码',
      text: '注册邮箱验证码：654321。验证码将在 10 分钟后失效，请勿转发给他人。',
      trace: { eventType: 'auth.registration_email_code' },
    });
    await sendMail({
      to: 'bind@example.com',
      subject: 'LIBEREAL · 绑定邮箱验证码',
      text: '绑定邮箱验证码：778899。验证码将在 10 分钟后失效。',
      trace: { eventType: 'account.email_bind_code' },
    });
    await sendMail({
      to: 'stepup@example.com',
      subject: 'LIBEREAL · 安全设置变更验证码',
      text: '本次安全设置变更验证码：112233。',
      trace: { eventType: 'security.step_up_email_code' },
    });

    const rows = await prisma.emailDeliveryLog.findMany({ orderBy: { createdAt: 'asc' } });
    expect(rows).toHaveLength(4);
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain(secretToken);
    expect(serialized).not.toContain('654321');
    expect(serialized).not.toContain('778899');
    expect(serialized).not.toContain('112233');
    for (const row of rows) {
      expect(row.isSensitive).toBe(true);
    }
    expect(rows[0].metadata).toBe(JSON.stringify({ safeLabel: 'ok' }));
  });

  it('scrubs tokens, Bearer secrets, API keys, and OTPs even on non-sensitive previews', () => {
    const raw = '链接 https://example.com/reset?token=secret123&code=998877 Bearer eyJhbGciOiJIUzI1NiJ9 re_1234567890abcdef 验证码：456789';
    const cleaned = redactMailText(raw);
    expect(cleaned).not.toContain('secret123');
    expect(cleaned).not.toContain('998877');
    expect(cleaned).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(cleaned).not.toContain('re_1234567890abcdef');
    expect(cleaned).not.toContain('456789');

    expect(buildSafeBodyPreview('plain body 验证码：888999', false, 'system.generic')).toBe('plain body 验证码：[REDACTED]');
  });

  it('records an explicit skipped log when ADMIN_EMAILS is unset', async () => {
    vi.stubEnv('ADMIN_EMAILS', '');
    vi.stubEnv('EMAIL_PROVIDER', 'console');

    sendAdminOperationalEmail({
      subject: 'LIBEREAL · 新订单',
      message: '新订单 ORD-100',
      path: '/admin/orders',
      trace: {
        eventType: 'admin.order_created',
        targetType: 'Order',
        targetId: 'ORD-100',
      },
    });

    await new Promise((r) => setTimeout(r, 50));

    const rows = await prisma.emailDeliveryLog.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      eventType: 'admin.order_created',
      status: 'skipped',
      deliveryState: 'not_sent',
      targetType: 'Order',
      targetId: 'ORD-100',
      recipientSearch: '',
    });
    expect(rows[0].errorMessage).toContain('ADMIN_EMAILS');
  });

  it('isolates log persistence failures without breaking sendMail', async () => {
    vi.stubEnv('EMAIL_PROVIDER', 'console');
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const spy = vi.spyOn(prisma.emailDeliveryLog, 'create').mockRejectedValueOnce(new Error('sqlite busy'));

    const result = await sendMail({
      to: 'user@example.com',
      subject: 'Test',
      text: 'Still succeeds',
    });

    expect(spy).toHaveBeenCalledOnce();
    expect(result).toEqual({ ok: true, provider: 'console' });
  });
});
