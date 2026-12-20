'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import TurnstileWidget from '@/components/TurnstileWidget';
import { helpFaqs, type HelpFaqItem } from '@/data/help-faqs';
import { formatBadgeCount } from '@/lib/design-vocabulary';
import type { PublicSupportConversationDto, PublicSupportMessageDto } from '@/lib/support-chat';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface NativeSupportWidgetProps {
  viewingProduct?: string | null;
  entryPath?: string | null;
}

type ActiveTab = 'home' | 'chat';
type WidgetLocale = 'zh' | 'en';
type PendingTurnstileAction = { type: 'message'; text: string } | { type: 'handoff' };

const POLL_INTERVAL_MS = 2_500;
const MAX_COMPOSER_CHARS = 1_000;
const SOUND_MUTE_STORAGE_KEY = 'libereal_support_sound_muted';

type UnreadPreview = { sender: string; content: string };

const soundMuteListeners = new Set<() => void>();
let inMemorySoundMuted = false;

function readSoundMutedPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage?.getItem(SOUND_MUTE_STORAGE_KEY);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    // Fall back to in-memory preference when localStorage is blocked.
  }
  return inMemorySoundMuted;
}

function writeSoundMutedPreference(muted: boolean) {
  inMemorySoundMuted = muted;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SOUND_MUTE_STORAGE_KEY, muted ? '1' : '0');
    }
  } catch {
    // Ignore storage access restrictions.
  }
  for (const listener of soundMuteListeners) listener();
}

function subscribeSoundMutedPreference(onStoreChange: () => void) {
  soundMuteListeners.add(onStoreChange);
  if (typeof window === 'undefined') {
    return () => {
      soundMuteListeners.delete(onStoreChange);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === SOUND_MUTE_STORAGE_KEY) onStoreChange();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    soundMuteListeners.delete(onStoreChange);
    window.removeEventListener('storage', onStorage);
  };
}

const HOME_TOP_FAQ_INDICES = [1, 3, 6, 0, 2] as const;

const EN_FAQS: HelpFaqItem[] = [
  {
    q: 'What payment methods are accepted?',
    a: 'Alipay orders settle before fulfillment (within 24 hours). Bank transfer, RJKJ, and CASMART orders support credit-line fulfillment with net-30 terms after delivery.',
  },
  {
    q: 'What is the typical shipping lead time?',
    a: 'In-stock reagents typically ship within 1–3 business days after payment confirmation or credit authorization. Built-to-order items follow the confirmed lead time on your quote.',
  },
  {
    q: 'Do you provide VAT invoices?',
    a: 'Yes. We issue VAT special and general invoices matching your order billing details, delivered either electronically or with shipment.',
  },
  {
    q: 'How do I place an order or request a quote?',
    a: 'Add purchasable items directly to your cart to check out online, or submit an inquiry form for bulk/custom specs and our sales team will respond within 24 hours.',
  },
  {
    q: 'How do Blue & Green Points work?',
    a: 'Blue Points apply as cash credit at checkout; Green Points are earned upon payment settlement (100 Green Points = ¥1) and become redeemable once unfrozen in your Points wallet.',
  },
  {
    q: 'Can I get technical protocol support?',
    a: 'Yes. Our technical support specialists assist with Western Blot, IHC, ELISA, and reagent selection workflows. Email support@libereal.cn or contact a live agent anytime.',
  },
];

const WIDGET_COPY: Record<WidgetLocale, {
  dialogAi: string;
  dialogHuman: string;
  chatTitleAi: string;
  chatTitleHuman: string;
  statusOnline: string;
  statusHumanActive: string;
  statusHumanRequested: string;
  statusOffline: string;
  heroTitle: string;
  heroSubtitle: string;
  startCardTitle: string;
  startCardSubtitle: string;
  faqSectionTitle: string;
  faqShowAll: string;
  faqShowLess: string;
  welcomeText: string;
  handoffButton: string;
  handoffPending: string;
  humanModeHint: string;
  resumeAi: string;
  newChat: string;
  emailContact: string;
  placeholder: string;
  typingHint: string;
  toggleLangLabel: string;
  toggleLangBadge: string;
  humanDefaultLabel: string;
  turnstileTitle: string;
  turnstileHint: string;
  turnstileCancel: string;
  muteSound: string;
  unmuteSound: string;
  newReplyDismissLabel: string;
}> = {
  zh: {
    dialogAi: 'LIBEREAL 智能客服',
    dialogHuman: 'LIBEREAL 人工客服',
    chatTitleAi: '智能客服',
    chatTitleHuman: '人工客服',
    statusOnline: 'Online',
    statusHumanActive: '专员在线',
    statusHumanRequested: '等待接入',
    statusOffline: 'Online',
    heroTitle: '欢迎您👋',
    heroSubtitle: '有什么可以效力？',
    startCardTitle: '开始聊天',
    startCardSubtitle: '我们会在几分钟内回复',
    faqSectionTitle: '常见问题快捷回复',
    faqShowAll: '展开全部',
    faqShowLess: '收起',
    welcomeText: '嘿👋有什么可以效力？您可以直接点选下方常见问题秒查答案，或询问具体货号、规格、预计货期及参考价。',
    handoffButton: '联系人工客服',
    handoffPending: '正在转接…',
    humanModeHint: '已接入人工客服 · 专员正在为您服务',
    resumeAi: '恢复智能客服',
    newChat: '新建对话',
    emailContact: '邮件联系我们',
    placeholder: '输入你的信息……',
    typingHint: '正在查询官网信息…',
    toggleLangLabel: 'Switch to English',
    toggleLangBadge: 'en',
    humanDefaultLabel: '人工客服专员',
    turnstileTitle: '安全验证',
    turnstileHint: '首次咨询需完成人机校验，通过后将自动发送（24小时内免重复验证）',
    turnstileCancel: '取消',
    muteSound: '关闭提示音',
    unmuteSound: '开启提示音',
    newReplyDismissLabel: '关闭新消息提示',
  },
  en: {
    dialogAi: 'LIBEREAL AI Assistant',
    dialogHuman: 'LIBEREAL Live Support',
    chatTitleAi: 'AI Assistant',
    chatTitleHuman: 'Live Agent',
    statusOnline: 'Online',
    statusHumanActive: 'Connected',
    statusHumanRequested: 'Connecting',
    statusOffline: 'Online',
    heroTitle: 'Welcome 👋',
    heroSubtitle: 'How can we help you?',
    startCardTitle: 'Start Chat',
    startCardSubtitle: 'We typically reply in a few minutes',
    faqSectionTitle: 'Quick Answers',
    faqShowAll: 'Show all',
    faqShowLess: 'Show less',
    welcomeText: 'Hi 👋 How can we help? Pick a quick FAQ below for instant answers, or ask about catalog numbers, lead time, and pricing.',
    handoffButton: 'Contact Live Agent',
    handoffPending: 'Connecting…',
    humanModeHint: 'Connected to live support · A specialist will reply shortly',
    resumeAi: 'Resume AI Assistant',
    newChat: 'New Conversation',
    emailContact: 'Email Support',
    placeholder: 'Type your message...',
    typingHint: 'Checking catalog information…',
    toggleLangLabel: '切换为中文',
    toggleLangBadge: '中',
    humanDefaultLabel: 'Support Specialist',
    turnstileTitle: 'Security Check',
    turnstileHint: 'Complete a quick one-time verification and your message will send automatically.',
    turnstileCancel: 'Cancel',
    muteSound: 'Mute Chime',
    unmuteSound: 'Unmute Chime',
    newReplyDismissLabel: 'Dismiss message preview',
  },
};

function LauncherSparkleChatIcon() {
  return (
    <svg aria-hidden="true" width="22" height="24" viewBox="0 0 24 26" fill="none">
      <path
        fill="#fff"
        d="M11.9482 1.22864C13.4127 1.22864 14.8156 1.49257 16.1123 1.97473C15.0762 2.50815 14.6466 3.60369 14.8213 4.60461C13.9185 4.30223 12.9527 4.13684 11.9482 4.13684C6.95702 4.13751 2.91141 8.18459 2.91113 13.1759C2.91152 18.1675 6.95748 22.2133 11.9482 22.214C12.9924 22.214 13.996 22.0336 14.9346 21.7052C15.2448 21.5971 15.5807 21.5412 15.9092 21.5421L19.4932 21.5587C19.798 21.5602 20.0104 21.2566 19.9043 20.9708L19.3525 19.4845C19.2022 19.0796 19.24 18.6286 19.4551 18.254L19.7949 17.6632C19.8161 17.6262 19.835 17.5941 19.8486 17.5714C19.8546 17.5615 19.8598 17.5501 19.8652 17.5411C20.5795 16.2496 20.9882 14.7645 20.9883 13.1759L20.9775 12.7101C20.9213 11.6028 20.663 10.5492 20.2432 9.58215C21.1508 9.59016 22.0622 9.11373 22.5088 8.15149L22.6455 7.85364C23.4447 9.45624 23.8973 11.2626 23.8975 13.1749C23.8974 15.2712 23.3576 17.2436 22.4092 18.9562C22.3509 19.0539 22.3394 19.1727 22.3789 19.2794L23.2783 21.6984L23.9492 23.505C24.1261 23.9812 23.7735 24.4876 23.2656 24.4855L15.8965 24.4503C14.6606 24.8829 13.3318 25.1232 11.9482 25.1232C5.35068 25.1225 0.00210114 19.7726 0.00195312 13.1749C0.00257863 6.57765 5.35097 1.22931 11.9482 1.22864Z"
      />
      <path
        fill="#fff"
        d="M19.5 1.1l1.15 2.45L23.1 4.7l-2.45 1.15L19.5 8.3l-1.15-2.45L15.9 4.7l2.45-1.15L19.5 1.1Z"
      />
      <circle cx="9.2" cy="13.2" r="1.45" fill="#fff" />
      <circle cx="14.7" cy="13.2" r="1.45" fill="#fff" />
    </svg>
  );
}

function ChatBubbleDotsIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={className}>
      <path
        d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7A2.5 2.5 0 0 1 16.5 16H10l-4 3.5V16H7.5A2.5 2.5 0 0 1 5 13.5v-7Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9.2" cy="10" r="1" fill="currentColor" />
      <circle cx="12" cy="10" r="1" fill="currentColor" />
      <circle cx="14.8" cy="10" r="1" fill="currentColor" />
    </svg>
  );
}

function HomeNavIcon({ className = 'h-[22px] w-[22px]' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={className}>
      <path
        d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronRightIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={className}>
      <path d="m8 5 5 5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function HeadsetIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={className}>
      <path
        d="M4.5 11.5V10a5.5 5.5 0 1 1 11 0v1.5M4.5 11.5A1.5 1.5 0 0 0 3 13v1.5A1.5 1.5 0 0 0 4.5 16h1v-4.5h-1Zm11 0h-1V16h1a1.5 1.5 0 0 0 1.5-1.5V13a1.5 1.5 0 0 0-1.5-1.5ZM10 16v1a1.5 1.5 0 0 0 1.5 1.5H13"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ExpandIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-[17px] w-[17px]">
      {expanded ? (
        <path
          d="M8 4.5v3.5H4.5M12 15.5V12h3.5M8 8 4 4m8 8 4 4"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M12.5 4H16v3.5M7.5 16H4v-3.5M16 4l-4.5 4.5M4 16l4.5-4.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-[17px] w-[17px]">
      <path d="M4 6h12M4 10h12M4 14h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function SendArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
      <path
        d="M3.5 10.2 16 4l-3.8 12-2.6-4.2-6.1-1.6Zm6.1 1.6L16 4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BotAvatar() {
  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--ks-action-border)] bg-white shadow-xs"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/favicon.png" alt="" className="h-[22px] w-[22px] object-contain" />
    </span>
  );
}

function isLocalOnlySupportMessageId(id: string): boolean {
  return id.startsWith('local-faq-') || id.startsWith('temp-');
}

function mergeMessages(prev: PublicSupportMessageDto[], incoming: PublicSupportMessageDto[]) {
  if (incoming.length === 0) return prev;
  const next = [...prev];
  const seen = new Set(next.map(item => item.id));
  let changed = false;

  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    // Reconcile optimistic temp visitor bubbles when polling returns the persisted row first.
    if (item.senderType === 'visitor' && !isLocalOnlySupportMessageId(item.id)) {
      const tempIdx = next.findIndex(
        existing => existing.id.startsWith('temp-visitor-')
          && existing.senderType === 'visitor'
          && existing.content === item.content,
      );
      if (tempIdx >= 0) {
        const replacedId = next[tempIdx]!.id;
        next[tempIdx] = item;
        seen.delete(replacedId);
        seen.add(item.id);
        changed = true;
        continue;
      }
    }
    next.push(item);
    seen.add(item.id);
    changed = true;
  }

  return changed ? next : prev;
}

function reconcileOptimisticMessage(
  prev: PublicSupportMessageDto[],
  tempId: string,
  userMessage: PublicSupportMessageDto,
  replyMessage?: PublicSupportMessageDto | null,
) {
  const alreadyHasServerUser = prev.some(item => item.id === userMessage.id);
  const base = alreadyHasServerUser
    ? prev.filter(item => item.id !== tempId)
    : prev.map(item => (item.id === tempId ? userMessage : item));
  const withUser = base.some(item => item.id === userMessage.id) ? base : [...base, userMessage];
  return replyMessage ? mergeMessages(withUser, [replyMessage]) : withUser;
}

/** 1:1 Knocket-style Libereal Chat widget with launcher hop, instant FAQ replies & anti-bot Turnstile gate. */
export default function NativeSupportWidget({ viewingProduct, entryPath }: NativeSupportWidgetProps) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [locale, setLocale] = useState<WidgetLocale>('zh');
  const [showAllFaqs, setShowAllFaqs] = useState(false);
  const [conversation, setConversation] = useState<PublicSupportConversationDto | null>(null);
  const [messages, setMessages] = useState<PublicSupportMessageDto[]>([]);
  const [aiOnline, setAiOnline] = useState(true);
  const [humanVerificationRequired, setHumanVerificationRequired] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingTurnstileAction | null>(null);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [draft, setDraft] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [sending, setSending] = useState(false);
  const [handoffPending, setHandoffPending] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadPreview, setUnreadPreview] = useState<UnreadPreview | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const soundMuted = useSyncExternalStore(
    subscribeSoundMutedPreference,
    readSoundMutedPreference,
    () => false,
  );

  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const tempSeqRef = useRef(0);
  const sendingRef = useRef(false);
  const openRef = useRef(open);
  const activeTabRef = useRef(activeTab);
  const lastIdRef = useRef<string | null>(null);
  const soundMutedRef = useRef(soundMuted);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const copyRef = useRef(WIDGET_COPY.zh);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    copyRef.current = WIDGET_COPY[locale];
  }, [locale]);

  useEffect(() => {
    soundMutedRef.current = soundMuted;
  }, [soundMuted]);

  useEffect(() => () => {
    try {
      void audioCtxRef.current?.close();
    } catch {
      // Ignore AudioContext teardown errors.
    }
  }, []);

  const getOrCreateAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    try {
      const AudioCtor = window.AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtor();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  const unlockAudioContext = useCallback(() => {
    if (soundMutedRef.current) return;
    void getOrCreateAudioContext();
  }, [getOrCreateAudioContext]);

  const playNotificationChime = useCallback(() => {
    if (soundMutedRef.current) return;
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    try {
      const start = ctx.currentTime;
      const notes: Array<{ freq: number; offset: number; duration: number }> = [
        { freq: 659.25, offset: 0, duration: 0.11 },
        { freq: 880, offset: 0.095, duration: 0.145 },
      ];
      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(note.freq, start + note.offset);
        gain.gain.setValueAtTime(0.0001, start + note.offset);
        gain.gain.exponentialRampToValueAtTime(0.06, start + note.offset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + note.offset + note.duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start + note.offset);
        osc.stop(start + note.offset + note.duration + 0.01);
      }
    } catch {
      // Audio playback can be restricted without affecting messaging UI.
    }
  }, [getOrCreateAudioContext]);

  const clearUnreadNotifications = useCallback(() => {
    setUnreadCount(0);
    setUnreadPreview(null);
  }, []);

  const toggleSoundMuted = useCallback(() => {
    const next = !soundMutedRef.current;
    soundMutedRef.current = next;
    writeSoundMutedPreference(next);
    if (!next) {
      void getOrCreateAudioContext();
    }
  }, [getOrCreateAudioContext]);

  const notifyIncomingReplies = useCallback((replies: PublicSupportMessageDto[]) => {
    const relevant = replies.filter(m => {
      if (m.senderType !== 'human' && m.senderType !== 'ai') return false;
      if (notifiedIdsRef.current.has(m.id)) return false;
      notifiedIdsRef.current.add(m.id);
      return true;
    });
    if (relevant.length === 0) return;

    const isHiddenView = !openRef.current || activeTabRef.current !== 'chat';
    const isBackgroundTab = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (!isHiddenView && !isBackgroundTab) return;

    if (isHiddenView) {
      const latest = relevant[relevant.length - 1]!;
      const fallbackSender = latest.senderType === 'human'
        ? copyRef.current.humanDefaultLabel
        : copyRef.current.chatTitleAi;
      setUnreadCount(prev => prev + relevant.length);
      setUnreadPreview({
        sender: latest.senderLabel || fallbackSender,
        content: latest.content,
      });
    }
    playNotificationChime();
  }, [playNotificationChime]);

  useEffect(() => {
    let lastServerId: string | null = null;
    for (let idx = messages.length - 1; idx >= 0; idx -= 1) {
      const candidate = messages[idx];
      if (candidate && !isLocalOnlySupportMessageId(candidate.id)) {
        lastServerId = candidate.id;
        break;
      }
    }
    lastIdRef.current = lastServerId;
  }, [messages]);

  useEffect(() => {
    if (!open || activeTab !== 'chat') return;
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
    const rafId = window.requestAnimationFrame(() => {
      if (listRef.current) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [open, activeTab, messages, sending, pendingAction]);

  useEffect(() => {
    if (open && activeTab === 'chat' && !pendingAction) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [open, activeTab, pendingAction]);

  const localizedFaqs = useMemo<HelpFaqItem[]>(
    () => (locale === 'en' ? EN_FAQS : helpFaqs),
    [locale],
  );

  const homeFaqs = useMemo<HelpFaqItem[]>(() => {
    if (locale === 'en') {
      return showAllFaqs ? EN_FAQS : EN_FAQS.slice(0, 5);
    }
    if (showAllFaqs) return helpFaqs;
    return HOME_TOP_FAQ_INDICES.map(idx => helpFaqs[idx]).filter((item): item is HelpFaqItem => Boolean(item));
  }, [locale, showAllFaqs]);

  const productPrompt = useMemo(
    () => (locale === 'en'
      ? (viewingProduct ? `Lead time & price for ${viewingProduct}?` : 'Lead time & price for DOJINDO L267?')
      : (viewingProduct ? `查询 ${viewingProduct} 的货期与参考价` : '查询 L267 的货期与参考价')),
    [viewingProduct, locale],
  );

  const chatQuickFaqs = useMemo<HelpFaqItem[]>(
    () => (locale === 'en'
      ? EN_FAQS.slice(0, 3)
      : [helpFaqs[1], helpFaqs[3], helpFaqs[6]].filter((item): item is HelpFaqItem => Boolean(item))),
    [locale],
  );

  const fetchSession = useCallback(async (incremental: boolean) => {
    try {
      const afterId = incremental ? lastIdRef.current : null;
      const query = afterId ? `?afterId=${encodeURIComponent(afterId)}` : '';
      const res = await fetch(`/api/support/session${query}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        aiOnline?: boolean;
        humanVerificationRequired?: boolean;
        conversation?: PublicSupportConversationDto | null;
        messages?: PublicSupportMessageDto[];
      };
      if (!data.ok) return;
      if (typeof data.aiOnline === 'boolean') setAiOnline(data.aiOnline);
      if (typeof data.humanVerificationRequired === 'boolean') {
        setHumanVerificationRequired(data.humanVerificationRequired);
      }
      setConversation(data.conversation ?? null);

      const incoming = data.messages ?? [];
      if (!incremental) {
        setMessages(prev => {
          if (prev.length === 0) return incoming;
          const hasServerMessages = prev.some(item => !isLocalOnlySupportMessageId(item.id));
          if (hasServerMessages) return mergeMessages(prev, incoming);
          const localOnly = prev.filter(item => isLocalOnlySupportMessageId(item.id));
          return incoming.length === 0 ? prev : mergeMessages(incoming, localOnly);
        });
        return;
      }
      if (incoming.length > 0) {
        setMessages(prev => mergeMessages(prev, incoming));
        notifyIncomingReplies(incoming);
      }
    } catch {
      // Transient polling errors do not disrupt active visitor input.
    }
  }, [notifyIncomingReplies]);

  useEffect(() => {
    void fetchSession(false);
  }, [fetchSession]);

  const isHumanMode = conversation?.status === 'human_requested' || conversation?.status === 'human_active';
  const shouldPoll = (open && activeTab === 'chat') || isHumanMode;

  useEffect(() => {
    if (!shouldPoll) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (sendingRef.current) return;
      void fetchSession(Boolean(lastIdRef.current));
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [shouldPoll, fetchSession]);

  const copy = WIDGET_COPY[locale];

  const handleFaqQuickReply = useCallback((faq: HelpFaqItem) => {
    unlockAudioContext();
    setOpen(true);
    setActiveTab('chat');
    clearUnreadNotifications();
    setMenuOpen(false);
    setErrorBanner(null);

    tempSeqRef.current += 1;
    const visitorId = `local-faq-q-${tempSeqRef.current}`;
    const answerId = `local-faq-a-${tempSeqRef.current}`;
    setMessages(prev => [
      ...prev,
      {
        id: visitorId,
        senderType: 'visitor',
        senderLabel: null,
        content: faq.q,
        suggestHandoff: false,
        createdAt: '',
      },
      {
        id: answerId,
        senderType: 'ai',
        senderLabel: copy.chatTitleAi,
        content: faq.a,
        suggestHandoff: true,
        createdAt: '',
      },
    ]);
  }, [copy.chatTitleAi, clearUnreadNotifications, unlockAudioContext]);

  const sendMessage = useCallback(async (rawText: string, options?: { skipTurnstileGate?: boolean }) => {
    const text = rawText.trim().slice(0, MAX_COMPOSER_CHARS);
    if (!text || sending || sendingRef.current) return;

    // Exact match against built-in FAQ quick-replies answers locally at zero LLM/API cost when in AI mode.
    if (!isHumanMode && !options?.skipTurnstileGate) {
      const exactFaq = localizedFaqs.find(item => item.q.trim() === text);
      if (exactFaq) {
        setDraft('');
        handleFaqQuickReply(exactFaq);
        return;
      }
    }

    setOpen(true);
    setActiveTab('chat');
    clearUnreadNotifications();
    unlockAudioContext();
    setMenuOpen(false);
    setErrorBanner(null);

    if (humanVerificationRequired && !options?.skipTurnstileGate) {
      setPendingAction({ type: 'message', text });
      setDraft('');
      return;
    }

    setDraft('');
    tempSeqRef.current += 1;
    const tempId = `temp-visitor-${tempSeqRef.current}`;
    const optimisticMsg: PublicSupportMessageDto = {
      id: tempId,
      senderType: 'visitor',
      senderLabel: null,
      content: text,
      suggestHandoff: false,
      createdAt: '',
    };
    setMessages(prev => [...prev, optimisticMsg]);
    sendingRef.current = true;
    setSending(true);

    try {
      const res = await fetch('/api/support/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: text,
          viewingProduct: viewingProduct ?? null,
          entryPath: entryPath ?? null,
          ...(honeypot ? { website: honeypot } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        code?: string;
        conversation?: PublicSupportConversationDto;
        userMessage?: PublicSupportMessageDto;
        replyMessage?: PublicSupportMessageDto | null;
        error?: string;
      } | null;

      if (res.status === 403 && (data?.code === 'TURNSTILE_REQUIRED' || data?.code === 'TURNSTILE_INVALID')) {
        setMessages(prev => prev.filter(item => item.id !== tempId));
        setHumanVerificationRequired(true);
        setPendingAction({ type: 'message', text });
        if (data?.code === 'TURNSTILE_INVALID') {
          setTurnstileResetSignal(prev => prev + 1);
          setErrorBanner(data.error || '安全验证未通过，请重新完成验证。');
        }
        return;
      }

      if (!res.ok || !data?.ok || !data.userMessage) {
        setMessages(prev => prev.filter(item => item.id !== tempId));
        setErrorBanner(data?.error || '发送失败，请稍后重试或点击「联系人工客服」。');
        setDraft(text);
        return;
      }

      setHumanVerificationRequired(false);
      if (data.conversation) setConversation(data.conversation);
      setMessages(prev => reconcileOptimisticMessage(prev, tempId, data.userMessage!, data.replyMessage));
      if (data.replyMessage) {
        notifyIncomingReplies([data.replyMessage]);
      }
    } catch {
      setMessages(prev => prev.filter(item => item.id !== tempId));
      setErrorBanner('网络连接异常，请稍后重试或直接联系 support@libereal.cn。');
      setDraft(text);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }, [
    sending,
    isHumanMode,
    localizedFaqs,
    humanVerificationRequired,
    viewingProduct,
    entryPath,
    honeypot,
    handleFaqQuickReply,
    clearUnreadNotifications,
    unlockAudioContext,
    notifyIncomingReplies,
  ]);

  const requestHandoff = useCallback(async (options?: { skipTurnstileGate?: boolean }) => {
    if (handoffPending) return;
    unlockAudioContext();
    setOpen(true);
    setActiveTab('chat');
    clearUnreadNotifications();
    setMenuOpen(false);
    setErrorBanner(null);

    if (humanVerificationRequired && !options?.skipTurnstileGate) {
      setPendingAction({ type: 'handoff' });
      return;
    }

    setHandoffPending(true);
    try {
      const res = await fetch('/api/support/handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          viewingProduct: viewingProduct ?? null,
          entryPath: entryPath ?? null,
          ...(honeypot ? { website: honeypot } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        code?: string;
        conversation?: PublicSupportConversationDto;
        systemMessage?: PublicSupportMessageDto | null;
        error?: string;
      } | null;

      if (res.status === 403 && (data?.code === 'TURNSTILE_REQUIRED' || data?.code === 'TURNSTILE_INVALID')) {
        setHumanVerificationRequired(true);
        setPendingAction({ type: 'handoff' });
        if (data?.code === 'TURNSTILE_INVALID') {
          setTurnstileResetSignal(prev => prev + 1);
          setErrorBanner(data.error || '安全验证未通过，请重新完成验证。');
        }
        return;
      }

      if (!res.ok || !data?.ok) {
        setErrorBanner(data?.error || '转接人工失败，您可直接发邮件至 support@libereal.cn。');
        return;
      }
      setHumanVerificationRequired(false);
      if (data.conversation) setConversation(data.conversation);
      if (data.systemMessage) {
        setMessages(prev => mergeMessages(prev, [data.systemMessage!]));
      }
    } catch {
      setErrorBanner('网络异常，暂时无法发起人工转接，请发送邮件至 support@libereal.cn。');
    } finally {
      setHandoffPending(false);
    }
  }, [handoffPending, humanVerificationRequired, viewingProduct, entryPath, honeypot, unlockAudioContext, clearUnreadNotifications]);

  const handleTurnstileVerified = useCallback(async (token: string) => {
    if (!token || !pendingAction) return;
    setErrorBanner(null);
    try {
      const verifyRes = await fetch('/api/support/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          turnstileToken: token,
          ...(honeypot ? { website: honeypot } : {}),
        }),
      });
      const verifyJson = (await verifyRes.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!verifyRes.ok || !verifyJson?.ok) {
        setErrorBanner(verifyJson?.error || '安全验证失败，请重试。');
        setTurnstileResetSignal(prev => prev + 1);
        return;
      }
      setHumanVerificationRequired(false);
      const action = pendingAction;
      setPendingAction(null);
      if (action.type === 'message') {
        await sendMessage(action.text, { skipTurnstileGate: true });
      } else {
        await requestHandoff({ skipTurnstileGate: true });
      }
    } catch {
      setErrorBanner('安全验证网络异常，请重试。');
      setTurnstileResetSignal(prev => prev + 1);
    }
  }, [pendingAction, honeypot, sendMessage, requestHandoff]);

  const resetConversation = async (action: 'new' | 'resume_ai') => {
    setMenuOpen(false);
    setErrorBanner(null);
    setPendingAction(null);
    try {
      const res = await fetch('/api/support/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        conversation?: PublicSupportConversationDto | null;
        systemMessage?: PublicSupportMessageDto | null;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        if (data?.error) setErrorBanner(data.error);
        return;
      }
      if (action === 'new') {
        setConversation(null);
        setMessages([]);
        clearUnreadNotifications();
        setActiveTab('chat');
        return;
      }
      setConversation(data.conversation ?? null);
      if (data.systemMessage) {
        setMessages(prev => mergeMessages(prev, [data.systemMessage!]));
      }
    } catch {
      // Non-fatal UI action; keep current state.
    }
  };

  const unreadBadge = formatBadgeCount(open && activeTab === 'chat' ? 0 : unreadCount);

  if (!open) {
    return (
      <div
        data-native-support-widget="true"
        className="libereal-support-widget fixed bottom-[calc(var(--mobile-bottom-nav-height)+0.75rem)] right-5 z-[calc(var(--site-header-z)+15)] flex flex-col items-end lg:bottom-10 lg:right-5"
      >
        {unreadPreview && unreadBadge && (
          <div className="mb-2.5 flex w-[256px] max-w-[calc(100vw-40px)] items-start gap-2 rounded-2xl border border-[var(--brand-color-border)] bg-[var(--ks-card-bg)] p-3 text-[var(--ks-text-primary)] shadow-[0_12px_32px_rgba(15,23,42,0.16)]">
            <button
              type="button"
              onClick={() => {
                unlockAudioContext();
                setOpen(true);
                setActiveTab('chat');
                clearUnreadNotifications();
              }}
              aria-label="查看客服新消息"
              className={`min-w-0 flex-1 text-left ${uiSurfaces.focusRing}`}
            >
              <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--ks-handoff-text)]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ks-online)]" aria-hidden="true" />
                <span className="truncate">{unreadPreview.sender}</span>
              </span>
              <span className="mt-1 line-clamp-2 block text-[12.5px] font-normal leading-[1.45] text-[var(--ks-text-primary)]">
                {unreadPreview.content}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setUnreadPreview(null)}
              aria-label={copy.newReplyDismissLabel}
              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[15px] leading-none text-[var(--ks-text-muted)] transition hover:bg-[var(--ks-nav-active-bg)] ${uiSurfaces.focusRing}`}
            >
              ×
            </button>
          </div>
        )}
        <div className="libereal-support-launcher-wrap relative">
          <span
            aria-hidden="true"
            className="libereal-support-launcher-halo pointer-events-none absolute inset-0 rounded-full bg-[var(--ks-primary)]"
          />
          <button
            type="button"
            onClick={() => {
              unlockAudioContext();
              setOpen(true);
              if (activeTab === 'chat') clearUnreadNotifications();
            }}
            aria-label="打开在线客服"
            className={`libereal-support-launcher relative flex h-12 w-12 items-center justify-center rounded-full bg-[var(--ks-primary)] text-white shadow-[0_8px_24px_rgba(131,167,141,0.42)] transition hover:bg-[var(--ks-primary-hover)] active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100 ${uiSurfaces.focusRing}`}
          >
            <LauncherSparkleChatIcon />
            {!unreadBadge && (
              <span
                aria-hidden="true"
                className="absolute bottom-0.5 left-0.5 h-2.5 w-2.5 rounded-full bg-[var(--ks-online)] ring-2 ring-white"
              />
            )}
            {unreadBadge && (
              <span className="absolute -right-1 -top-1 inline-flex min-w-[20px] items-center justify-center rounded-full bg-[var(--brand-color-error)] px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums text-white shadow">
                {unreadBadge}
              </span>
            )}
          </button>
        </div>
      </div>
    );
  }

  const dialogLabel = isHumanMode ? copy.dialogHuman : copy.dialogAi;
  const chatTitle = isHumanMode ? copy.chatTitleHuman : copy.chatTitleAi;
  const statusText = conversation?.status === 'human_active'
    ? copy.statusHumanActive
    : conversation?.status === 'human_requested'
      ? copy.statusHumanRequested
      : aiOnline
        ? copy.statusOnline
        : copy.statusOffline;

  const renderTopControls = () => (
    <div className="flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        onClick={() => setLocale(prev => (prev === 'zh' ? 'en' : 'zh'))}
        aria-label={copy.toggleLangLabel}
        className={`inline-flex min-h-[44px] min-w-[36px] sm:min-h-[32px] sm:min-w-[30px] items-center justify-center rounded-lg px-1.5 text-[12px] font-semibold tracking-wide text-white/95 transition hover:bg-white/15 ${uiSurfaces.focusRing}`}
      >
        {copy.toggleLangBadge}
      </button>

      <button
        type="button"
        onClick={() => setExpanded(prev => !prev)}
        aria-label={expanded ? '还原窗口大小' : '放大客服窗口'}
        className={`inline-flex min-h-[44px] min-w-[38px] sm:min-h-[32px] sm:min-w-[32px] items-center justify-center rounded-lg text-white/95 transition hover:bg-white/15 ${uiSurfaces.focusRing}`}
      >
        <ExpandIcon expanded={expanded} />
      </button>

      <div className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen(prev => !prev)}
          aria-label="客服菜单"
          aria-expanded={menuOpen}
          className={`inline-flex min-h-[44px] min-w-[38px] sm:min-h-[32px] sm:min-w-[32px] items-center justify-center rounded-lg text-white/95 transition hover:bg-white/15 ${uiSurfaces.focusRing}`}
        >
          <MenuIcon />
        </button>
        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 top-full z-20 mt-1.5 w-44 rounded-xl border border-[var(--brand-color-border)] bg-[var(--ks-card-bg)] p-1 text-[var(--ks-text-primary)] shadow-xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void resetConversation('new')}
              className={`flex min-h-[40px] w-full items-center rounded-lg px-3 text-left text-[12px] font-normal hover:bg-[var(--ks-nav-active-bg)] ${uiSurfaces.focusRing}`}
            >
              {copy.newChat}
            </button>
            {isHumanMode && (
              <button
                type="button"
                role="menuitem"
                onClick={() => void resetConversation('resume_ai')}
                className={`flex min-h-[40px] w-full items-center rounded-lg px-3 text-left text-[12px] font-normal hover:bg-[var(--ks-nav-active-bg)] ${uiSurfaces.focusRing}`}
              >
                {copy.resumeAi}
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                toggleSoundMuted();
                setMenuOpen(false);
              }}
              className={`flex min-h-[40px] w-full items-center rounded-lg px-3 text-left text-[12px] font-normal hover:bg-[var(--ks-nav-active-bg)] ${uiSurfaces.focusRing}`}
            >
              {soundMuted ? copy.unmuteSound : copy.muteSound}
            </button>
            <a
              role="menuitem"
              href="mailto:support@libereal.cn"
              className={`flex min-h-[40px] w-full items-center rounded-lg px-3 text-[12px] font-normal text-[var(--ks-handoff-text)] hover:bg-[var(--ks-nav-active-bg)] ${uiSurfaces.focusRing}`}
            >
              {copy.emailContact}
            </a>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => {
          setMenuOpen(false);
          setOpen(false);
        }}
        aria-label="关闭客服窗口"
        className={`inline-flex min-h-[44px] min-w-[38px] sm:min-h-[32px] sm:min-w-[32px] items-center justify-center rounded-lg text-[20px] font-normal leading-none text-white/95 transition hover:bg-white/15 ${uiSurfaces.focusRing}`}
      >
        ×
      </button>
    </div>
  );

  return (
    <div
      data-native-support-widget="true"
      className={`libereal-support-widget fixed bottom-[calc(var(--mobile-bottom-nav-height)+0.75rem)] right-3 sm:right-5 z-[calc(var(--site-overlay-z)+50)] lg:bottom-10 lg:right-5 flex flex-col overflow-hidden rounded-[20px] bg-[var(--ks-card-bg)] text-[var(--ks-text-primary)] shadow-[0_12px_40px_rgba(0,0,0,0.14)] dark:border dark:border-[var(--brand-color-border)] max-h-[calc(100dvh-96px-env(safe-area-inset-bottom,0px))] lg:max-h-[calc(100dvh-56px)] ${
        expanded
          ? 'h-[min(760px,calc(100dvh-80px))] w-[calc(100vw-24px)] max-w-[520px]'
          : 'h-[min(680px,calc(100dvh-100px))] w-[calc(100vw-24px)] max-w-[400px]'
      }`}
      role="dialog"
      aria-label={dialogLabel}
    >
      {/* Main Content: Home Tab (default) or Chat Tab */}
      {activeTab === 'home' ? (
        <div className="flex flex-1 flex-col overflow-y-auto bg-[var(--ks-card-bg)]">
          {/* Knocket Silky Sage Hero Header */}
          <div className="libereal-support-hero relative flex min-h-[250px] shrink-0 flex-col justify-start overflow-hidden px-6 pt-8 pb-10">
            <svg
              aria-hidden="true"
              viewBox="0 0 400 320"
              fill="none"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <defs>
                <linearGradient id="ks-wave-a" x1="0.15" y1="0" x2="0.85" y2="1">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
                  <stop offset="55%" stopColor="#ffffff" stopOpacity="0.06" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="ks-wave-b" x1="0.9" y1="0.05" x2="0.2" y2="0.95">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.24" />
                  <stop offset="60%" stopColor="#ffffff" stopOpacity="0.05" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d="M225 -20C295 85 335 205 320 320H400V-20H225Z" fill="url(#ks-wave-a)" />
              <path d="M-20 110C90 50 220 85 360 210L400 320H-20V110Z" fill="url(#ks-wave-b)" />
            </svg>

            <div className="absolute right-4 top-3.5 z-10">{renderTopControls()}</div>

            <div className="relative z-10">
              <div className="relative flex h-14 w-14 items-center justify-center rounded-full border-[3px] border-white bg-white shadow-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/favicon.png" alt="LIBEREAL" className="h-10 w-10 object-contain" />
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 right-0 h-3 w-3 rounded-full border-2 border-white bg-[var(--ks-online)]"
                />
              </div>

              <h2 className="mt-6 text-[34px] font-extrabold leading-[1.2] tracking-[-0.02em] text-white">
                {copy.heroTitle}
              </h2>
              <p className="mt-2 text-[16px] font-normal leading-[1.4] text-white/92">
                {copy.heroSubtitle}
              </p>
            </div>
          </div>

          {/* Rounded Overlapping Action Sheet + Instant FAQ Quick Replies */}
          <div
            className="relative z-10 -mt-5 flex-1 space-y-3 rounded-t-[20px] px-5 pt-5 pb-5"
            style={{ background: 'var(--ks-sheet-bg)' }}
          >
            <button
              type="button"
              onClick={() => {
                unlockAudioContext();
                setActiveTab('chat');
                clearUnreadNotifications();
              }}
              className={`flex min-h-[72px] w-full items-center gap-3.5 rounded-[14px] border border-[var(--ks-action-border)] bg-[var(--ks-action-bg)] p-4 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition hover:shadow-md active:scale-[0.99] motion-reduce:transition-none ${uiSurfaces.focusRing}`}
            >
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--ks-action-icon-bg)] text-[var(--ks-action-accent)]"
              >
                <ChatBubbleDotsIcon className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold leading-[1.35] text-[var(--ks-text-primary)]">
                  {copy.startCardTitle}
                </span>
                <span className="mt-0.5 block text-[13px] font-normal leading-[1.35] text-[var(--ks-text-muted)]">
                  {copy.startCardSubtitle}
                </span>
              </span>
              <span
                aria-hidden="true"
                className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--ks-action-accent)] text-[var(--ks-action-accent)]"
              >
                <ChevronRightIcon />
              </span>
            </button>

            {/* Instant FAQ Quick-Reply Panel (0ms local reply, zero LLM burn) */}
            <div className="rounded-[14px] border border-[var(--ks-action-border)] bg-[var(--ks-action-bg)] px-4 py-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--ks-text-primary)]">
                  {copy.faqSectionTitle}
                </span>
                {localizedFaqs.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllFaqs(prev => !prev)}
                    className={`text-[11.5px] font-medium text-[var(--ks-action-accent)] hover:underline ${uiSurfaces.focusRing}`}
                  >
                    {showAllFaqs ? copy.faqShowLess : copy.faqShowAll}
                  </button>
                )}
              </div>
              <div className="divide-y divide-[var(--ks-action-border)]">
                {homeFaqs.map(faq => (
                  <button
                    key={faq.q}
                    type="button"
                    onClick={() => handleFaqQuickReply(faq)}
                    className={`flex min-h-[40px] w-full items-center justify-between gap-2 py-2 text-left text-[12.5px] font-normal text-[var(--ks-text-primary)] transition hover:text-[var(--ks-action-accent)] ${uiSurfaces.focusRing}`}
                  >
                    <span className="line-clamp-1">{faq.q}</span>
                    <ChevronRightIcon className="h-3.5 w-3.5 shrink-0 text-[var(--ks-text-muted)]" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Knocket Sage Chat Header */}
          <header className="libereal-support-chat-header relative flex h-[58px] shrink-0 items-center justify-between gap-2 px-4 text-white">
            <div className="flex min-w-0 items-center gap-2.5">
              <h2 className="truncate text-[17px] font-bold leading-[25px] text-white">
                {chatTitle}
              </h2>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-normal text-white/92">
                <span className="h-2 w-2 rounded-full bg-[var(--ks-online)]" aria-hidden="true" />
                <span>{statusText}</span>
              </span>
            </div>

            {renderTopControls()}
          </header>

          {/* Chat Thread */}
          <div ref={listRef} className="flex-1 space-y-3.5 overflow-y-auto bg-[var(--ks-card-bg)] px-4 py-4">
            <div className="flex items-start gap-2.5">
              <BotAvatar />
              <div className="max-w-[82%] rounded-[4px_14px_14px_14px] bg-[var(--ks-bot-bubble-bg)] px-4 py-3 text-[13.5px] font-normal leading-[1.6] text-[var(--ks-bot-bubble-text)]">
                {copy.welcomeText}
              </div>
            </div>

            {messages.length === 0 && !sending && (
              <div className="flex flex-wrap gap-1.5 pl-[42px]">
                <button
                  type="button"
                  onClick={() => void sendMessage(productPrompt)}
                  className={`min-h-[34px] rounded-xl border border-[var(--ks-primary)]/40 bg-[var(--ks-bot-bubble-bg)] px-3 py-1 text-left text-[11.5px] font-normal text-[var(--ks-handoff-text)] transition hover:border-[var(--ks-primary)] ${uiSurfaces.focusRing}`}
                >
                  {productPrompt}
                </button>
                {chatQuickFaqs.map(faq => (
                  <button
                    key={faq.q}
                    type="button"
                    onClick={() => handleFaqQuickReply(faq)}
                    className={`min-h-[34px] rounded-xl border border-[var(--ks-action-border)] bg-[var(--ks-bot-bubble-bg)] px-3 py-1 text-left text-[11.5px] font-normal text-[var(--ks-bot-bubble-text)] transition hover:border-[var(--ks-primary)] ${uiSurfaces.focusRing}`}
                  >
                    {faq.q}
                  </button>
                ))}
              </div>
            )}

            {messages.map(msg => {
              if (msg.senderType === 'system') {
                return (
                  <div key={msg.id} className="flex justify-center px-2">
                    <div className="rounded-full bg-[var(--ks-bot-bubble-bg)] px-3 py-1 text-center text-[11px] font-normal text-[var(--ks-text-muted)]">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              if (msg.senderType === 'visitor') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[82%] rounded-[14px_14px_4px_14px] bg-[var(--ks-primary)] px-3.5 py-2.5 text-[13.5px] font-normal leading-[1.55] text-white whitespace-pre-wrap break-words">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex items-start gap-2.5">
                  <BotAvatar />
                  <div className="flex max-w-[82%] flex-col items-start">
                    {msg.senderType === 'human' && (
                      <span className="mb-1 text-[11px] font-medium text-[var(--ks-handoff-text)]">
                        {msg.senderLabel || copy.humanDefaultLabel}
                      </span>
                    )}
                    <div className="rounded-[4px_14px_14px_14px] bg-[var(--ks-bot-bubble-bg)] px-4 py-3 text-[13.5px] font-normal leading-[1.6] text-[var(--ks-bot-bubble-text)] whitespace-pre-wrap break-words">
                      {msg.content}
                    </div>
                  </div>
                </div>
              );
            })}

            {sending && !isHumanMode && (
              <div className="flex items-start gap-2.5">
                <BotAvatar />
                <div className="rounded-[4px_14px_14px_14px] bg-[var(--ks-bot-bubble-bg)] px-4 py-2.5 text-[12px] font-normal text-[var(--ks-text-muted)]">
                  {copy.typingHint}
                </div>
              </div>
            )}
          </div>

          {errorBanner && (
            <div className="border-t border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-1.5 text-[11px] text-[var(--brand-color-error-text)]">
              {errorBanner}
            </div>
          )}

          {/* Inline Cloudflare Turnstile Challenge Strip for Unverified Anonymous Visitors */}
          {pendingAction && (
            <div className="border-t border-[var(--ks-nav-border)] bg-[var(--ks-bot-bubble-bg)] px-4 py-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[11.5px]">
                <span className="font-semibold text-[var(--ks-text-primary)]">{copy.turnstileTitle}</span>
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="text-[11px] text-[var(--ks-text-muted)] hover:underline"
                >
                  {copy.turnstileCancel}
                </button>
              </div>
              <p className="mb-2 text-[11px] text-[var(--ks-text-muted)]">{copy.turnstileHint}</p>
              <TurnstileWidget
                theme="auto"
                resetSignal={turnstileResetSignal}
                onVerify={token => {
                  if (token) void handleTurnstileVerified(token);
                }}
              />
            </div>
          )}

          {/* Outlined "联系人工客服" Strip Above Composer */}
          <div className="flex items-center justify-between gap-2 bg-[var(--ks-card-bg)] px-4 pb-2 pt-1">
            {isHumanMode ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-normal text-[var(--ks-handoff-text)]">
                  <HeadsetIcon />
                  <span>{copy.humanModeHint}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void resetConversation('resume_ai')}
                  className={`inline-flex min-h-[28px] shrink-0 items-center rounded-md px-2 text-[11px] font-normal text-[var(--ks-text-muted)] hover:bg-[var(--ks-nav-active-bg)] ${uiSurfaces.focusRing}`}
                >
                  {copy.resumeAi}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void requestHandoff()}
                disabled={handoffPending}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-[10px] border border-[var(--ks-primary)] bg-[var(--ks-handoff-bg)] px-3 py-1 text-[13px] font-normal text-[var(--ks-handoff-text)] transition hover:bg-[var(--ks-nav-active-bg)] active:scale-[0.975] motion-reduce:transition-none ${uiSurfaces.focusRing}`}
              >
                <HeadsetIcon />
                <span>{handoffPending ? copy.handoffPending : copy.handoffButton}</span>
              </button>
            )}
          </div>

          {/* Floating Rounded Input Composer */}
          <form
            onSubmit={event => {
              event.preventDefault();
              void sendMessage(draft);
            }}
            className="bg-[var(--ks-card-bg)] px-4 pb-3"
          >
            <input
              type="text"
              name="website"
              value={honeypot}
              onChange={event => setHoneypot(event.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="hidden"
            />
            <div className="flex items-center gap-2 rounded-[18px] border border-[var(--ks-composer-border)] bg-[var(--ks-composer-bg)] px-3.5 py-1.5 shadow-[0_2px_12px_rgba(15,23,42,0.06)]">
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={event => setDraft(event.target.value)}
                maxLength={MAX_COMPOSER_CHARS}
                disabled={sending && !isHumanMode}
                placeholder={copy.placeholder}
                aria-label="输入咨询内容"
                className="libereal-support-composer-input min-h-[36px] min-w-0 flex-1 bg-transparent px-1 text-[16px] leading-[1.4] sm:text-[13px] font-normal text-[var(--ks-text-primary)] placeholder:text-[var(--ks-text-muted)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={(sending && !isHumanMode) || !draft.trim()}
                aria-label="发送消息"
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--ks-primary)] text-white transition hover:bg-[var(--ks-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45 active:scale-[0.975] motion-reduce:transition-none ${uiSurfaces.focusRing}`}
              >
                <SendArrowIcon />
              </button>
            </div>
          </form>
        </>
      )}

      {/* Knocket-style Bottom Two-Tab Navigation (Zero Watermark) */}
      <nav
        aria-label="客服窗口导航"
        className="grid grid-cols-2 gap-3 border-t border-[var(--ks-nav-border)] bg-[var(--ks-nav-bg)] px-4 py-2.5"
      >
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          aria-label="首页"
          aria-pressed={activeTab === 'home'}
          className={`flex min-h-[44px] items-center justify-center rounded-[12px] transition ${
            activeTab === 'home'
              ? 'bg-[var(--ks-nav-active-bg)] text-[var(--ks-primary)]'
              : 'text-[var(--ks-nav-inactive)] hover:bg-[var(--ks-nav-active-bg)]/60'
          } ${uiSurfaces.focusRing}`}
        >
          <HomeNavIcon />
        </button>
        <button
          type="button"
          onClick={() => {
            unlockAudioContext();
            setActiveTab('chat');
            clearUnreadNotifications();
          }}
          aria-label="对话"
          aria-pressed={activeTab === 'chat'}
          className={`flex min-h-[44px] items-center justify-center rounded-[12px] transition ${
            activeTab === 'chat'
              ? 'bg-[var(--ks-nav-active-bg)] text-[var(--ks-primary)]'
              : 'text-[var(--ks-nav-inactive)] hover:bg-[var(--ks-nav-active-bg)]/60'
          } ${uiSurfaces.focusRing}`}
        >
          <span className="relative inline-flex items-center justify-center">
            <ChatBubbleDotsIcon className="h-[22px] w-[22px]" />
            {activeTab !== 'chat' && unreadBadge && (
              <span className="absolute -right-2.5 -top-1.5 inline-flex min-w-[17px] items-center justify-center rounded-full bg-[var(--brand-color-error)] px-1 py-0.5 text-[10px] font-medium leading-none tabular-nums text-white shadow">
                {unreadBadge}
              </span>
            )}
          </span>
        </button>
      </nav>
    </div>
  );
}
