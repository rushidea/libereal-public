import type { uiSurfaces } from '@/lib/ui-surfaces';

export const MAIL_WEBHOOK_LABELS: Record<string, string> = {
  sent: '已投递至上游',
  delivered: '已送达',
  delivery_delayed: '投递延迟',
  bounced: '退信',
  complained: '垃圾投诉',
  failed: '上游失败',
  opened: '已打开',
  clicked: '已点击',
};

export const MAIL_WEBHOOK_BADGE_TONES: Record<string, keyof typeof uiSurfaces.semantic.badge> = {
  sent: 'info',
  delivered: 'success',
  delivery_delayed: 'warning',
  bounced: 'error',
  complained: 'error',
  failed: 'error',
  opened: 'success',
  clicked: 'success',
};
