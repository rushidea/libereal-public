import { describe, expect, it } from 'vitest';
import {
  concentricRadius,
  DESIGN_VOCABULARY,
  DESIGN_VOCABULARY_BY_SLUG,
  formatBadgeCount,
  formatRelativeTime,
  getCharLimitState,
  groupDigits,
  maskSecret,
  middleTruncate,
  partitionTags,
  splitOtpDigits,
} from '@/lib/design-vocabulary';

describe('design vocabulary catalog & utilities', () => {
  it('registers all 105 vocabulary terms with unique ids and slugs', () => {
    expect(DESIGN_VOCABULARY).toHaveLength(105);
    expect(new Set(DESIGN_VOCABULARY.map((t) => t.id)).size).toBe(105);
    expect(new Set(DESIGN_VOCABULARY.map((t) => t.slug)).size).toBe(105);
    expect(DESIGN_VOCABULARY.map((t) => t.id)).toEqual(
      Array.from({ length: 105 }, (_, idx) => idx + 1),
    );
    expect(DESIGN_VOCABULARY.filter((t) => t.issues.includes('New'))).toHaveLength(5);

    expect(DESIGN_VOCABULARY_BY_SLUG['badge-counter']?.status).toBe('active');
    expect(DESIGN_VOCABULARY_BY_SLUG['inline-code']?.status).toBe('active');
    expect(DESIGN_VOCABULARY_BY_SLUG['destructive-action']?.status).toBe('active');
    expect(DESIGN_VOCABULARY_BY_SLUG['bottom-aligned-cta']?.status).toBe('baseline');
    expect(DESIGN_VOCABULARY_BY_SLUG['sticky-column']?.status).toBe('baseline');
    expect(DESIGN_VOCABULARY_BY_SLUG['dropzone']?.status).toBe('baseline');
    expect(DESIGN_VOCABULARY_BY_SLUG['proportional-inputs']?.status).toBe('deferred');
    expect(DESIGN_VOCABULARY_BY_SLUG['digit-grouping']?.status).toBe('deferred');
    expect(DESIGN_VOCABULARY_BY_SLUG['tag-overflow']?.status).toBe('deferred');
    expect(DESIGN_VOCABULARY_BY_SLUG['viewport-flip']?.status).toBe('deferred');
    expect(DESIGN_VOCABULARY_BY_SLUG['selection-toolbar']?.status).toBe('deferred');
  });

  it('preserves the 70 staging slugs and keeps conversation and agent UI deferred', () => {
    const previousSlugs = [
      'padding', 'gap', 'line-height', 'proximity', 'whitespace',
      'divider-vs-space', 'hierarchy', 'font-weight', 'tracking', 'tabular-numbers',
      'text-balance', 'line-clamp', 'baseline-alignment', 'shortcut-hint', 'middle-truncation',
      'accent', 'contrast', 'muted-text', 'semantic-color', 'tint-and-shade',
      'disabled-state', 'border-radius', 'concentric-radius', 'nested-cards', 'hairline-border',
      'optical-alignment', 'avatar-stack', 'icon-container', 'badge-counter', 'layered-shadow',
      'scrim', 'edge-fade', 'sticky-header', 'floating-bar', 'easing',
      'directional-motion', 'spring', 'stagger', 'press-state', 'shared-element',
      'origin-aware-motion', 'hover-reveal', 'loading-button', 'button-hierarchy', 'touch-target',
      'empty-state', 'inline-validation', 'skeleton', 'popover-vs-tooltip', 'modal-vs-drawer',
      'tabs-vs-segmented', 'switch-vs-checkbox', 'command-palette', 'bento-grid', 'progressive-disclosure',
      'combobox', 'input-affix', 'split-button', 'breadcrumb', 'prompt-composer',
      'streaming-text', 'thinking-disclosure', 'citation-pill', 'slash-command', 'diff-view',
      'undo-toast', 'suggested-prompts', 'tool-call-steps', 'context-chips', 'approval-gate',
    ];
    for (const slug of previousSlugs) {
      expect(DESIGN_VOCABULARY_BY_SLUG[slug]?.slug).toBe(slug);
    }
    const active = DESIGN_VOCABULARY.slice(89).filter((term) => term.status !== 'deferred');
    expect(active.map(({ slug, status }) => ({ slug, status }))).toEqual([
      { slug: 'undo-toast', status: 'active' },
    ]);
  });

  it('marks the vocabulary used by visible storefront and member controls as active', () => {
    for (const slug of [
      'key-value-alignment',
      'hanging-indent',
      'edge-fade',
      'exit-motion',
      'scroll-snap',
      'number-ticker',
      'loading-button',
      'tabs-vs-segmented',
      'bento-grid',
      'input-affix',
      'step-indicator',
      'otp-input',
      'secret-field',
      'character-counter',
      'undo-toast',
    ]) {
      expect(DESIGN_VOCABULARY_BY_SLUG[slug]?.status, slug).toBe('active');
    }
    expect(DESIGN_VOCABULARY_BY_SLUG.skeleton?.status).toBe('baseline');
    expect(DESIGN_VOCABULARY_BY_SLUG.skeleton?.reference).toContain('AccountRecordState.tsx');
    expect(DESIGN_VOCABULARY_BY_SLUG['hold-to-confirm']?.status).toBe('deferred');
    expect(DESIGN_VOCABULARY_BY_SLUG['sparkline']?.status).toBe('deferred');
    expect(DESIGN_VOCABULARY_BY_SLUG['segmented-bar']?.status).toBe('deferred');
  });

  it('formats badge counters cleanly with 99+ cap and zero hiding', () => {
    expect(formatBadgeCount(0)).toBeNull();
    expect(formatBadgeCount(-3)).toBeNull();
    expect(formatBadgeCount(Number.NaN)).toBeNull();
    expect(formatBadgeCount(1)).toBe('1');
    expect(formatBadgeCount(99)).toBe('99');
    expect(formatBadgeCount(100)).toBe('99+');
    expect(formatBadgeCount(14, 9)).toBe('9+');
  });

  it('truncates long identifiers in the middle while keeping start and suffix readable', () => {
    expect(middleTruncate('短标题', 12, 8)).toBe('短标题');
    expect(middleTruncate('AB1234567890-LONG-EXPERIMENT-PANEL-XYZ99', 10, 6)).toBe(
      'AB12345678…-XYZ99',
    );
  });

  it('calculates concentric inner radii without collapsing below min', () => {
    expect(concentricRadius(16, 6)).toBe(10);
    expect(concentricRadius(20, 10)).toBe(10);
    expect(concentricRadius(6, 8)).toBe(2);
  });

  it('splits OTP digits cleanly into fixed-length single-character cells', () => {
    expect(splitOtpDigits('')).toEqual(['', '', '', '', '', '']);
    expect(splitOtpDigits('12-3 4')).toEqual(['1', '2', '3', '4', '', '']);
    expect(splitOtpDigits('482910')).toEqual(['4', '8', '2', '9', '1', '0']);
    expect(splitOtpDigits('48291099')).toEqual(['4', '8', '2', '9', '1', '0']);
    expect(splitOtpDigits('a9b8c7d', 4)).toEqual(['9', '8', '7', '']);
  });

  it('formats relative time labels cleanly', () => {
    const now = new Date('2026-12-01T12:00:00Z').getTime();
    expect(formatRelativeTime(now - 15_000, now)).toBe('刚刚');
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5 分钟前');
    expect(formatRelativeTime(now - 3 * 3600_000, now)).toBe('3 小时前');
    expect(formatRelativeTime(now - 4 * 86_400_000, now)).toBe('4 天前');
    expect(formatRelativeTime(now - 40 * 86_400_000, now)).toBe('2026-10-22');
  });

  it('masks secret tokens and tracks character budget state', () => {
    expect(maskSecret('')).toBe('');
    expect(maskSecret('short')).toBe('••••');
    expect(maskSecret('sk_live_123456789a2f', 7, 4)).toBe('sk_live••••9a2f');
    expect(getCharLimitState('hello', 10)).toEqual({ length: 5, remaining: 5, over: false });
    expect(getCharLimitState('hello world', 5)).toEqual({ length: 11, remaining: -6, over: true });
  });

  it('masks secrets when one or both visible lengths are zero or invalid', () => {
    const sample = 'DEMO-ONLY';
    expect(maskSecret(sample, 0, 0)).toBe('••••');
    expect(maskSecret(sample, 2, 0)).toBe('DE••••');
    expect(maskSecret(sample, 0, 2)).toBe('••••LY');
    expect(maskSecret(sample, -1, -2)).toBe('••••');
    expect(maskSecret(sample, Infinity, Number.NaN)).toBe('••••');
    expect(maskSecret(sample, -1, 2.9)).toBe('••••LY');
  });

  it('groups long digits and partitions overflowing tag lists', () => {
    expect(groupDigits('')).toBe('');
    expect(groupDigits('6222 0202 0010 9876')).toBe('6222 0202 0010 9876');
    expect(groupDigits('6222020200109876')).toBe('6222 0202 0010 9876');
    expect(partitionTags(['HPLC', '抗体', '科研', '现货'], 2)).toEqual({
      visible: ['HPLC', '抗体'],
      overflow: ['科研', '现货'],
      overflowCount: 2,
    });
    expect(partitionTags(['HPLC'], 2)).toEqual({
      visible: ['HPLC'],
      overflow: [],
      overflowCount: 0,
    });
  });
});
