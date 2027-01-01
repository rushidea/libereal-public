'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, ExternalLink, Eye, FileEdit, Inbox, Loader2, RefreshCw, ScrollText, Trash2, Users } from 'lucide-react';
import { LETTER_FIELDS, LETTER_STARTERS, LETTER_STATUS_LABELS, type LetterTemplate, type LetterFields } from '@/lib/business-letter-content';
import type { LetterDeliveryReceipt, LetterDraft, LetterListCounts, LetterListRange, LetterListView, LetterSummary } from '@/lib/business-letters';
import type { LetterContact } from '@/lib/business-letter-contacts';
import { MAIL_WEBHOOK_BADGE_TONES, MAIL_WEBHOOK_LABELS } from '@/lib/mail-delivery-ui';
import BusinessLetterContacts from '@/components/admin/BusinessLetterContacts';
import {
  AdminConfirmDialog,
  AdminDrawer,
  AdminFilterBar,
  AdminPagination,
  AdminStatCards,
  adminErrorMessage,
  type AdminFilterGroup,
  type AdminStatCard,
} from '@/components/admin/workbench';
import {
  workbenchBadgeText,
  workbenchControl,
  workbenchDanger,
  workbenchPrimaryHover,
  workbenchSelected,
} from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';

type ActiveTab = 'records' | 'compose' | 'contacts' | 'templates';
type EditTemplate = Omit<LetterTemplate, 'id' | 'revision'> & { id?: string; revision?: number };
type ViewSnapshot = {
  message: { to: string[]; from: string; replyTo: string; subject: string; html: string; text: string };
  source: { reviewId: string; scope: { inquiryId?: string; brand: string; catalogNumber: string; quantity: number } } | null;
  contact?: { companyName: string; contactName: string; revision: number };
};
type LetterResult = {
  providerMessageId?: string;
  error?: string;
};

const emptyFields: LetterFields = { salutation: '', business_reference: '', products: '', details: '', signature: '' };
const EMPTY_COUNTS: LetterListCounts = {
  all: 0,
  needsReview: 0,
  workerPending: 0,
  manualPending: 0,
  accepted: 0,
  superseded: 0,
  cancelled: 0,
};

const SHANGHAI_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function parseLetterJson<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function formatDateTime(value: string): string {
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? value : SHANGHAI_FORMATTER.format(dt);
}

function statusBadgeTone(status: string, isSuperseded = false): keyof typeof uiSurfaces.semantic.badge {
  if (isSuperseded || status === 'cancelled') return 'default';
  if (status === 'accepted') return 'success';
  if (status === 'rejected' || status === 'unknown' || status === 'sending') return 'error';
  if (status === 'approved') return 'info';
  return 'warning';
}

function isTab(value: string): value is ActiveTab {
  return value === 'records' || value === 'compose' || value === 'contacts' || value === 'templates';
}

function isView(value: string): value is LetterListView {
  return ['all', 'needs_review', 'worker_pending', 'manual_pending', 'accepted', 'superseded', 'cancelled'].includes(value);
}

const VIEW_OPTIONS = [
  { value: 'all', label: '全部有效信函' },
  { value: 'needs_review', label: '异常待核对' },
  { value: 'worker_pending', label: 'AI 专员待审' },
  { value: 'manual_pending', label: '人工待发草稿' },
  { value: 'accepted', label: '服务商已接收' },
  { value: 'superseded', label: '已被替代草稿' },
  { value: 'cancelled', label: '已作废草稿' },
];

const ORIGIN_OPTIONS = [
  { value: 'all', label: '全部来源' },
  { value: 'worker', label: 'AI 专员自动准备' },
  { value: 'manual', label: '人工准备' },
];

const RANGE_OPTIONS = [
  { value: 'all', label: '全部时间' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
  { value: '90d', label: '近 90 天' },
];

export default function BusinessLettersManager({
  initialReviewId = '',
  initialReference = '',
  initialTab = '',
  initialInquiryId = '',
  initialQuery = '',
  initialView = '',
  onInspectMailTrace,
}: {
  initialReviewId?: string;
  initialReference?: string;
  initialTab?: string;
  initialInquiryId?: string;
  initialQuery?: string;
  initialView?: string;
  onInspectMailTrace?: (params: { q: string; targetType?: string; targetId?: string }) => void;
} = {}) {
  const defaultTab: ActiveTab = isTab(initialTab)
    ? initialTab
    : initialReviewId || initialReference
      ? 'compose'
      : 'records';

  const [activeTab, setActiveTab] = useState<ActiveTab>(defaultTab);
  const [templates, setTemplates] = useState<LetterTemplate[]>([]);
  const [rights, setRights] = useState({ canManage: false, canSend: false, canReadLetters: false });

  // Server-paginated records state
  const [letters, setLetters] = useState<LetterSummary[]>([]);
  const [letterTotal, setLetterTotal] = useState(0);
  const [counts, setCounts] = useState<LetterListCounts>(EMPTY_COUNTS);
  const [manualRecordsLoading, setManualRecordsLoading] = useState(false);
  const [settledLettersQuery, setSettledLettersQuery] = useState<string | null>(null);
  const [viewFilter, setViewFilter] = useState<LetterListView>(isView(initialView) ? initialView : 'all');
  const [originFilter, setOriginFilter] = useState<'all' | 'worker' | 'manual'>('all');
  const [rangeFilter, setRangeFilter] = useState<LetterListRange>('all');
  const [statusFilter, setStatusFilter] = useState('');
  const [letterQuery, setLetterQuery] = useState(initialQuery);
  const [inquiryFilter, setInquiryFilter] = useState(initialInquiryId);
  const [includeSuperseded, setIncludeSuperseded] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // On-demand detail drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerLetter, setDrawerLetter] = useState<LetterDraft | null>(null);
  const [drawerReceipt, setDrawerReceipt] = useState<LetterDeliveryReceipt | null>(null);
  const [drawerConfirmed, setDrawerConfirmed] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<{ id: string; reference: string } | null>(null);

  // Template & compose state
  const [editor, setEditor] = useState<EditTemplate | null>(null);
  const [templatePreview, setTemplatePreview] = useState<{ html: string; text: string } | null>(null);
  const [templateId, setTemplateId] = useState('');
  const [to, setTo] = useState('');
  const [contact, setContact] = useState<LetterContact | null>(null);
  const [reference, setReference] = useState(initialReference);
  const [reviewId, setReviewId] = useState(initialReviewId);
  const [fields, setFields] = useState<LetterFields>(emptyFields);
  const [preview, setPreview] = useState<LetterDraft | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lettersControllerRef = useRef<AbortController | null>(null);

  const invalidate = () => {
    setPreview(null);
    setConfirmed(false);
    setNotice('');
  };

  const lettersParams = useMemo(() => {
    const params = new URLSearchParams({
      view: viewFilter,
      origin: originFilter,
      range: rangeFilter,
      page: String(page),
      pageSize: String(pageSize),
    });
    if (statusFilter) params.set('status', statusFilter);
    if (letterQuery.trim()) params.set('q', letterQuery.trim());
    if (inquiryFilter.trim()) params.set('inquiryId', inquiryFilter.trim());
    if (includeSuperseded) params.set('includeSuperseded', '1');
    return params.toString();
  }, [viewFilter, originFilter, rangeFilter, statusFilter, letterQuery, inquiryFilter, includeSuperseded, page, pageSize]);

  const recordsLoading = manualRecordsLoading || (rights.canReadLetters && settledLettersQuery !== lettersParams);

  const fetchLettersPayload = useCallback(async (query: string, signal: AbortSignal) => {
    const result = await fetch(`/api/admin/business-letters?${query}`, {
      cache: 'no-store',
      signal,
    });
    if (signal.aborted) return null;
    const records = await result.json().catch(() => null);
    if (!result.ok) {
      throw new Error(adminErrorMessage(records?.error, { status: result.status, fallback: '信函记录加载失败' }));
    }
    return records as { letters?: LetterSummary[]; total?: number; counts?: LetterListCounts } | null;
  }, []);

  const loadLetters = useCallback(async () => {
    lettersControllerRef.current?.abort();
    const controller = new AbortController();
    lettersControllerRef.current = controller;
    setManualRecordsLoading(true);
    try {
      const records = await fetchLettersPayload(lettersParams, controller.signal);
      if (!records || controller.signal.aborted) return;
      const list = Array.isArray(records.letters) ? records.letters : [];
      setLetters(list);
      setLetterTotal(typeof records.total === 'number' ? records.total : list.length);
      setCounts(records.counts ?? EMPTY_COUNTS);
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return;
      setError(e instanceof Error ? e.message : '信函记录加载失败');
    } finally {
      if (!controller.signal.aborted) {
        setManualRecordsLoading(false);
        setSettledLettersQuery(lettersParams);
      }
    }
  }, [fetchLettersPayload, lettersParams]);

  const loadTemplates = useCallback(async () => {
    const response = await fetch('/api/admin/business-letter-templates', { cache: 'no-store' });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(adminErrorMessage(data?.error, { status: response.status, fallback: '模板加载失败' }));
    }
    setTemplates(data?.templates ?? []);
    setRights({
      canManage: Boolean(data?.canManage),
      canSend: Boolean(data?.canSend),
      canReadLetters: Boolean(data?.canReadLetters),
    });
  }, []);

  useEffect(() => {
    let active = true;
    void fetch('/api/admin/business-letter-templates', { cache: 'no-store' })
      .then(async (response) => {
        if (!active) return;
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(adminErrorMessage(data?.error, { status: response.status, fallback: '模板加载失败' }));
        }
        setTemplates(data?.templates ?? []);
        setRights({
          canManage: Boolean(data?.canManage),
          canSend: Boolean(data?.canSend),
          canReadLetters: Boolean(data?.canReadLetters),
        });
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : '加载失败');
      });
    return () => {
      active = false;
      lettersControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!rights.canReadLetters) return;
    lettersControllerRef.current?.abort();
    const controller = new AbortController();
    lettersControllerRef.current = controller;
    let active = true;
    void fetch(`/api/admin/business-letters?${lettersParams}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (result) => {
        if (!active || controller.signal.aborted) return;
        const records = await result.json().catch(() => null);
        if (!result.ok) {
          throw new Error(adminErrorMessage(records?.error, { status: result.status, fallback: '信函记录加载失败' }));
        }
        const list = Array.isArray(records?.letters) ? records.letters : [];
        setLetters(list);
        setLetterTotal(typeof records?.total === 'number' ? records.total : list.length);
        setCounts(records?.counts ?? EMPTY_COUNTS);
      })
      .catch((e) => {
        if (!active || controller.signal.aborted || (e as { name?: string })?.name === 'AbortError') return;
        setError(e instanceof Error ? e.message : '信函记录加载失败');
      })
      .finally(() => {
        if (active && !controller.signal.aborted) {
          setSettledLettersQuery(lettersParams);
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [rights.canReadLetters, lettersParams]);

  async function operation(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作未完成，请刷新后核对');
    } finally {
      setBusy(false);
    }
  }

  async function post(path: string, body: unknown) {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(adminErrorMessage(data?.error, { status: response.status, fallback: '操作未完成' }));
    }
    return data;
  }

  async function openLetterDrawer(id: string) {
    setDrawerOpen(true);
    setDrawerLoading(true);
    setDrawerLetter(null);
    setDrawerReceipt(null);
    setDrawerConfirmed(false);
    setError('');
    try {
      const res = await fetch(`/api/admin/business-letters/${encodeURIComponent(id)}`, { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(adminErrorMessage(data?.error, { status: res.status, fallback: '信函详情加载失败' }));
      }
      setDrawerLetter(data?.letter ?? null);
      setDrawerReceipt(data?.deliveryReceipt ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '信函详情加载失败');
      setDrawerOpen(false);
    } finally {
      setDrawerLoading(false);
    }
  }

  async function executeCancel(target: { id: string; reference: string }, reasonText: string) {
    await operation(async () => {
      const data = await post('/api/admin/business-letters', {
        action: 'cancel',
        id: target.id,
        reason: reasonText.trim(),
      });
      if (preview?.id === target.id) setPreview(data.letter);
      if (drawerLetter?.id === target.id) setDrawerLetter(data.letter);
      setNotice(`已作废「${target.reference}」草稿。`);
      if (rights.canReadLetters) await loadLetters();
    });
  }

  const snapshot = parseLetterJson<ViewSnapshot>(preview?.snapshot);
  const previewResult = parseLetterJson<LetterResult>(preview?.result);
  const drawerSnapshot = parseLetterJson<ViewSnapshot>(drawerLetter?.snapshot);
  const drawerResult = parseLetterJson<LetterResult>(drawerLetter?.result);
  const selected = templates.find((template) => template.id === templateId);
  const inputClass = `${uiSurfaces.input} ${workbenchControl} w-full p-2 text-sm`;
  const buttonClass = `${uiSurfaces.button} ${workbenchControl} px-3 py-2 text-sm disabled:opacity-50`;
  const primaryButtonClass = `${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} px-4 py-2 text-sm disabled:opacity-50`;

  const statCards: AdminStatCard[] = useMemo(
    () => [
      {
        id: 'needs_review',
        label: '异常待核对',
        value: counts.needsReview,
        tone: counts.needsReview > 0 ? 'error' : 'default',
        active: viewFilter === 'needs_review',
        description: '发送中 / 拒绝 / 结果未知',
      },
      {
        id: 'worker_pending',
        label: 'AI 专员待审',
        value: counts.workerPending,
        tone: counts.workerPending > 0 ? 'warning' : 'default',
        active: viewFilter === 'worker_pending',
        description: '自动询价草稿，待人工确认发送',
      },
      {
        id: 'manual_pending',
        label: '人工待发草稿',
        value: counts.manualPending,
        tone: 'info',
        active: viewFilter === 'manual_pending',
        description: '人工预览尚未发送',
      },
      {
        id: 'accepted',
        label: '服务商已接收',
        value: counts.accepted,
        tone: 'success',
        active: viewFilter === 'accepted',
        description: '已获发信服务商回执确认',
      },
    ],
    [counts, viewFilter],
  );

  const filterGroups: AdminFilterGroup[] = useMemo(
    () => [
      {
        id: 'view',
        label: '视图分组',
        value: viewFilter,
        options: VIEW_OPTIONS,
        onChange: (next) => {
          setViewFilter(isView(next) ? next : 'all');
          setPage(1);
        },
      },
      {
        id: 'origin',
        label: '来源',
        value: originFilter,
        options: ORIGIN_OPTIONS,
        onChange: (next) => {
          setOriginFilter(next === 'worker' || next === 'manual' ? next : 'all');
          setPage(1);
        },
      },
      {
        id: 'range',
        label: '时间范围',
        value: rangeFilter,
        options: RANGE_OPTIONS,
        onChange: (next) => {
          setRangeFilter(next === '7d' || next === '30d' || next === '90d' ? next : 'all');
          setPage(1);
        },
      },
      {
        id: 'status',
        label: '状态',
        value: statusFilter,
        options: [
          { value: '', label: '全部状态' },
          ...Object.entries(LETTER_STATUS_LABELS).map(([value, label]) => ({ value, label })),
        ],
        onChange: (next) => {
          setStatusFilter(next);
          setPage(1);
        },
      },
    ],
    [viewFilter, originFilter, rangeFilter, statusFilter],
  );

  const urgentCount = counts.needsReview + counts.workerPending;
  const tabButtons: Array<{ id: ActiveTab; label: string; badge?: number; icon: typeof Inbox; visible: boolean }> = [
    { id: 'records', label: '信函工作台', badge: urgentCount > 0 ? urgentCount : undefined, icon: Inbox, visible: rights.canReadLetters },
    { id: 'compose', label: '起草与发函', icon: FileEdit, visible: rights.canSend || (!rights.canReadLetters && !rights.canManage) },
    { id: 'contacts', label: '供应商通讯录', icon: Users, visible: rights.canReadLetters },
    { id: 'templates', label: '信函模板', icon: ScrollText, visible: true },
  ];

  const handleSelectContact = (selectedContact: LetterContact) => {
    setContact(selectedContact);
    setTo(selectedContact.email);
    setFields((current) => ({ ...current, salutation: selectedContact.salutation || `${selectedContact.contactName}：` }));
    invalidate();
    setActiveTab('compose');
    setNotice(`已选用 ${selectedContact.companyName} · ${selectedContact.contactName}，请在下方填写信函并预览。`);
  };

  return (
    <div className="space-y-6">
      {error && <p role="alert" className={`rounded-lg p-3 text-sm ${uiSurfaces.statusError}`}>{error}</p>}
      {notice && <p role="status" className={`rounded-lg p-3 text-sm ${uiSurfaces.statusSuccess}`}>{notice}</p>}

      <nav aria-label="商务信函工作区切换" className={`flex flex-wrap gap-2 rounded-[var(--brand-border-radius-lg)] p-2 ${uiSurfaces.toolbar}`}>
        {tabButtons.filter((tab) => tab.visible).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-[var(--brand-border-radius)] px-3.5 py-2 text-sm font-medium tabular-nums ${workbenchControl} ${
                active ? workbenchSelected : `${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
              {tab.badge != null && (
                <span className={`${uiSurfaces.semantic.badge[counts.needsReview > 0 ? 'error' : 'warning']} ${workbenchBadgeText}`}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <fieldset disabled={busy} className="space-y-6 disabled:opacity-70">
        {activeTab === 'records' && rights.canReadLetters && (
          <div className="space-y-5">
            <AdminStatCards
              cards={statCards}
              label="信函队列筛选"
              onSelect={(next) => {
                setViewFilter(next && isView(next) ? next : 'all');
                setPage(1);
              }}
            />

            {inquiryFilter && (
              <div className={`flex flex-wrap items-center justify-between gap-2 rounded-[var(--brand-border-radius-lg)] px-4 py-2.5 text-sm ${uiSurfaces.statusInfo}`}>
                <span>正在查看关联业务单据：<b className="font-mono">{inquiryFilter}</b> 的全部往来信函</span>
                <button
                  type="button"
                  onClick={() => {
                    setInquiryFilter('');
                    setPage(1);
                  }}
                  className={`${buttonClass} py-1 text-xs`}
                >
                  查看全部单据
                </button>
              </div>
            )}

            <AdminFilterBar
              value={letterQuery}
              onSearch={(next) => {
                setLetterQuery(next);
                setPage(1);
              }}
              placeholder="搜索业务编号、收件邮箱、供应商、主题、货号或回执编号"
              groups={filterGroups}
              onReset={() => {
                setViewFilter('all');
                setOriginFilter('all');
                setRangeFilter('all');
                setStatusFilter('');
                setLetterQuery('');
                setInquiryFilter('');
                setIncludeSuperseded(false);
                setPage(1);
              }}
            >
              <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 px-2 text-sm ${uiSurfaces.textSecondary}`}>
                <input
                  type="checkbox"
                  checked={includeSuperseded}
                  onChange={(e) => {
                    setIncludeSuperseded(e.target.checked);
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded border-[var(--surface-border)]"
                />
                含已被替代 / 已作废草稿（{(counts.superseded + counts.cancelled).toLocaleString('zh-CN')}）
              </label>
              <button
                type="button"
                onClick={() => void loadLetters()}
                disabled={recordsLoading}
                className={`inline-flex items-center gap-1.5 ${buttonClass}`}
              >
                <RefreshCw className={`h-4 w-4 ${recordsLoading ? 'animate-spin' : ''}`} />
                刷新记录
              </button>
            </AdminFilterBar>

            <div className={`dv-admin-scroll rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`} role="region" aria-label="商务信函记录列表" tabIndex={0}>
              <table className="min-w-[960px] w-full text-left text-sm tabular-nums">
                <thead className={`border-b border-[var(--surface-border)] bg-[var(--surface-muted)] text-xs ${uiSurfaces.mutedText}`}>
                  <tr>
                    <th className="px-4 py-3 font-medium">业务编号与主题</th>
                    <th className="px-4 py-3 font-medium">收件方 / 供应商</th>
                    <th className="px-3 py-3 font-medium">来源</th>
                    <th className="px-3 py-3 font-medium">状态与回执</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">创建时间</th>
                    <th className="px-4 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--surface-border)]">
                  {recordsLoading && letters.length === 0 ? (
                    <tr>
                      <td colSpan={6} className={`px-4 py-12 text-center ${uiSurfaces.mutedText}`}>
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          正在加载信函列表…
                        </span>
                      </td>
                    </tr>
                  ) : letters.length === 0 ? (
                    <tr>
                      <td colSpan={6} className={`px-4 py-12 text-center ${uiSurfaces.mutedText}`}>
                        暂无符合条件的信函记录
                      </td>
                    </tr>
                  ) : (
                    letters.map((letter) => {
                      const tone = statusBadgeTone(letter.status, letter.isSuperseded);
                      const statusLabel = letter.isSuperseded
                        ? '已被新预览替代'
                        : LETTER_STATUS_LABELS[letter.status] || letter.status;
                      return (
                        <tr key={letter.id} className="align-top">
                          <td className="px-4 py-3">
                            <div className={`font-medium ${uiSurfaces.titleText}`}>{letter.businessReference}</div>
                            {letter.subject && (
                              <div className={`mt-0.5 line-clamp-1 text-xs ${uiSurfaces.textSecondary}`}>{letter.subject}</div>
                            )}
                            {(letter.linkedBrand || letter.linkedCatalogNumber || letter.linkedInquiryId) && (
                              <div className={`mt-1 text-xs ${uiSurfaces.mutedText}`}>
                                {[letter.linkedInquiryId && `询价 ${letter.linkedInquiryId}`, letter.linkedBrand, letter.linkedCatalogNumber]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {(letter.contactCompany || letter.contactName) && (
                              <div className={`text-xs font-medium ${uiSurfaces.titleText}`}>
                                {[letter.contactCompany, letter.contactName].filter(Boolean).join(' · ')}
                              </div>
                            )}
                            <div className={`break-all text-xs ${uiSurfaces.textSecondary}`}>
                              {letter.recipientEmail || '—'}
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span className={`${uiSurfaces.semantic.badge[letter.origin === 'worker' ? 'info' : 'default']} ${workbenchBadgeText}`}>
                              {letter.origin === 'worker' ? (
                                <span className="inline-flex items-center gap-1">
                                  <Bot className="h-3 w-3" />
                                  AI 专员
                                </span>
                              ) : (
                                '人工准备'
                              )}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`${uiSurfaces.semantic.badge[tone]} ${workbenchBadgeText}`}>{statusLabel}</span>
                              {letter.webhookStatus && (
                                <span
                                  className={`${uiSurfaces.semantic.badge[MAIL_WEBHOOK_BADGE_TONES[letter.webhookStatus] ?? 'default']} ${workbenchBadgeText}`}
                                >
                                  送达：{MAIL_WEBHOOK_LABELS[letter.webhookStatus] || letter.webhookStatus}
                                </span>
                              )}
                            </div>
                            {letter.providerMessageId && (
                              <div className={`mt-1 font-mono text-[11px] ${uiSurfaces.mutedText}`}>
                                回执 {letter.providerMessageId}
                              </div>
                            )}
                            {letter.webhookDetail && ['bounced', 'complained', 'failed', 'delivery_delayed'].includes(letter.webhookStatus ?? '') && (
                              <div className="mt-1 max-w-xs text-xs text-[var(--brand-color-error-text)]">
                                {letter.webhookDetail}
                              </div>
                            )}
                            {letter.resultError && (
                              <div className="mt-1 max-w-xs text-xs text-[var(--brand-color-error-text)]">
                                {letter.resultError}
                              </div>
                            )}
                          </td>
                          <td className={`px-3 py-3 whitespace-nowrap text-xs ${uiSurfaces.textSecondary}`}>
                            {formatDateTime(letter.createdAt)}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                className={buttonClass}
                                onClick={() => void openLetterDrawer(letter.id)}
                              >
                                <span className="inline-flex items-center gap-1">
                                  <Eye className="h-3.5 w-3.5" />
                                  查看详情
                                </span>
                              </button>
                              {rights.canSend && letter.status === 'draft' && (
                                <button
                                  type="button"
                                  onClick={() => setCancelTarget({ id: letter.id, reference: letter.businessReference })}
                                  className={`inline-flex items-center gap-1 px-2.5 py-2 text-xs ${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  作废
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <AdminPagination
              page={page}
              pageSize={pageSize}
              total={letterTotal}
              onPageChange={setPage}
              onPageSizeChange={(nextSize, nextPage) => {
                setPageSize(nextSize);
                setPage(nextPage);
              }}
            />
          </div>
        )}

        {activeTab === 'compose' && (
          <div className="space-y-6">
            {rights.canReadLetters && (
              <BusinessLetterContacts
                canSelect={rights.canSend}
                onChanged={(updated) => {
                  if (contact?.id === updated.id) {
                    const usable = updated.enabled && Boolean(updated.email);
                    setContact(usable ? updated : null);
                    setTo(usable ? updated.email : '');
                    setFields((current) => ({ ...current, salutation: usable ? updated.salutation || `${updated.contactName}：` : '' }));
                  }
                  invalidate();
                }}
                onSelect={handleSelectContact}
              />
            )}

            <section className={`${uiSurfaces.panel} space-y-4 rounded-[var(--brand-border-radius-lg)] p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className={`font-medium ${uiSurfaces.titleText}`}>可用信函模板</h2>
                {rights.canManage && (
                  <button type="button" className={buttonClass} onClick={() => setActiveTab('templates')}>
                    管理全部模板
                  </button>
                )}
              </div>
              {!templates.length && <p className={`text-sm ${uiSurfaces.mutedText}`}>暂无模板，请前往「信函模板」标签页创建。</p>}
              <ul className="divide-y divide-[var(--surface-border)]">
                {templates.map((template) => (
                  <li key={template.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <p className={`font-medium ${uiSurfaces.titleText}`}>
                        {template.name}{' '}
                        <span className={`text-xs ${uiSurfaces.mutedText}`}>
                          第 {template.revision} 版 · {template.enabled ? '已启用' : '已停用'}
                        </span>
                      </p>
                      <p className={`text-sm ${uiSurfaces.textSecondary}`}>{template.subject}</p>
                    </div>
                    {rights.canSend && (
                      <button
                        type="button"
                        disabled={!template.enabled}
                        className={buttonClass}
                        onClick={() => {
                          setTemplateId(template.id);
                          setEditor(null);
                          invalidate();
                        }}
                      >
                        调用模板
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            {rights.canSend && (
              <section className={`${uiSurfaces.panel} space-y-4 rounded-[var(--brand-border-radius-lg)] p-5`}>
                <h2 className={`font-medium ${uiSurfaces.titleText}`}>填写信函</h2>
                <form
                  className="grid gap-4 sm:grid-cols-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void operation(async () => {
                      if (!selected) throw new Error('请选择已启用的模板');
                      setConfirmed(false);
                      const data = await post('/api/admin/business-letters', {
                        action: 'preview',
                        templateId,
                        templateRevision: selected.revision,
                        to,
                        businessReference: reference,
                        fields,
                        ...(reviewId ? { reviewId } : {}),
                        ...(contact ? { contactId: contact.id, contactRevision: contact.revision } : {}),
                      });
                      setPreview(data.letter);
                      if (rights.canReadLetters) await loadLetters();
                    });
                  }}
                >
                  <label className={`text-sm ${uiSurfaces.titleText}`}>
                    模板
                    <select
                      className={`mt-1 ${inputClass}`}
                      required
                      value={templateId}
                      onChange={(e) => {
                        setTemplateId(e.target.value);
                        invalidate();
                      }}
                    >
                      <option value="">请选择模板</option>
                      {templates.filter((t) => t.enabled).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} · 第 {t.revision} 版
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={`text-sm ${uiSurfaces.titleText}`}>
                    收件人邮箱
                    <input
                      className={`mt-1 ${inputClass}`}
                      required
                      type="email"
                      value={to}
                      onChange={(e) => {
                        setTo(e.target.value);
                        setContact(null);
                        invalidate();
                      }}
                    />
                  </label>
                  {contact && (
                    <p className={`text-sm sm:col-span-2 ${uiSurfaces.textSecondary}`}>
                      已选用：{contact.companyName} · {contact.contactName} · 第 {contact.revision} 版。修改收件地址将改为手工填写。
                    </p>
                  )}
                  <label className={`text-sm ${uiSurfaces.titleText}`}>
                    业务编号
                    <input
                      className={`mt-1 ${inputClass}`}
                      required
                      maxLength={160}
                      value={reference}
                      onChange={(e) => {
                        setReference(e.target.value);
                        invalidate();
                      }}
                    />
                  </label>
                  <label className={`text-sm ${uiSurfaces.titleText}`}>
                    关联供应商询价任务（可选）
                    <input
                      className={`mt-1 ${inputClass}`}
                      maxLength={100}
                      value={reviewId}
                      onChange={(e) => {
                        setReviewId(e.target.value);
                        invalidate();
                      }}
                    />
                  </label>
                  {Object.entries(LETTER_FIELDS)
                    .filter(([key]) => key !== 'business_reference')
                    .map(([key, label]) => (
                      <label key={key} className={`text-sm sm:col-span-2 ${uiSurfaces.titleText}`}>
                        {label}
                        <textarea
                          className={`mt-1 ${uiSurfaces.input} w-full p-2 text-sm`}
                          rows={key === 'salutation' ? 1 : 3}
                          maxLength={6000}
                          value={fields[key as keyof LetterFields]}
                          disabled={key === 'products' && Boolean(reviewId)}
                          placeholder={key === 'products' && reviewId ? '预览时从关联询价读取产品与数量' : ''}
                          onChange={(e) => {
                            setFields({ ...fields, [key]: e.target.value });
                            invalidate();
                          }}
                        />
                      </label>
                    ))}
                  <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                    <button type="submit" className={primaryButtonClass}>生成完整预览</button>
                    <span className={`text-xs ${uiSurfaces.mutedText}`}>此步骤仅保存预览，不发送。</span>
                  </div>
                </form>
              </section>
            )}

            {preview && snapshot && (
              <section className={`${uiSurfaces.panel} space-y-4 rounded-[var(--brand-border-radius-lg)] p-5`}>
                <div className="flex flex-wrap justify-between gap-2">
                  <h2 className={`font-medium ${uiSurfaces.titleText}`}>发送前预览</h2>
                  <span className={`text-sm ${uiSurfaces.textSecondary}`}>
                    {LETTER_STATUS_LABELS[preview.status] || preview.status}
                  </span>
                </div>
                <dl className={`grid gap-2 text-sm ${uiSurfaces.text}`}>
                  <div>发件人：{snapshot.message.from}</div>
                  <div>回复地址：{snapshot.message.replyTo}</div>
                  <div>唯一收件人：{snapshot.message.to.join('、')}（无抄送或密送）</div>
                  <div>主题：{snapshot.message.subject}</div>
                  <div className="tabular-nums">
                    业务编号：{preview.businessReference} · 模板第 {preview.templateRevision} 版
                  </div>
                </dl>
                {snapshot.source && (
                  <p className={`text-sm tabular-nums ${uiSurfaces.textSecondary}`}>
                    已关联原询价：{snapshot.source.scope.brand} {snapshot.source.scope.catalogNumber} × {snapshot.source.scope.quantity}。原商品和条件变化后须重新核对。
                  </p>
                )}
                {snapshot.contact && (
                  <p className={`text-sm tabular-nums ${uiSurfaces.textSecondary}`}>
                    收件联系人：{snapshot.contact.companyName} · {snapshot.contact.contactName} · 第 {snapshot.contact.revision} 版。资料变更后须重新预览确认。
                  </p>
                )}
                <iframe
                  title="商务信函 HTML 预览"
                  sandbox=""
                  referrerPolicy="no-referrer"
                  srcDoc={snapshot.message.html}
                  style={{ backgroundColor: '#ffffff' }}
                  className="h-[720px] w-full rounded-lg border border-[var(--surface-border)]"
                />
                <details>
                  <summary className={`cursor-pointer text-sm ${uiSurfaces.textSecondary}`}>纯文本版本</summary>
                  <pre className={`mt-3 whitespace-pre-wrap text-sm ${uiSurfaces.text}`}>{snapshot.message.text}</pre>
                </details>
                {rights.canSend && ['draft', 'approved'].includes(preview.status) && (
                  <div className="space-y-3">
                    <label className={`inline-flex min-h-11 cursor-pointer items-start gap-2 text-sm ${uiSurfaces.titleText}`}>
                      <input
                        type="checkbox"
                        checked={confirmed}
                        onChange={(e) => setConfirmed(e.target.checked)}
                        className="mt-1 h-4 w-4 rounded border-[var(--surface-border)]"
                      />
                      我已核对本次收件人、完整内容及业务授权，确认发送这封信函。
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={primaryButtonClass}
                        disabled={!confirmed}
                        onClick={() =>
                          void operation(async () => {
                            const data = await post('/api/admin/business-letters', {
                              action: 'send',
                              id: preview.id,
                              approvalHash: preview.approvalHash,
                              confirm: true,
                            });
                            setPreview(data.letter);
                            setConfirmed(false);
                            if (rights.canReadLetters) await loadLetters();
                            setNotice(LETTER_STATUS_LABELS[data.letter.status] || '请核对发送结果');
                          })
                        }
                      >
                        确认并发送
                      </button>
                      {preview.status === 'draft' && (
                        <button
                          type="button"
                          onClick={() => setCancelTarget({ id: preview.id, reference: preview.businessReference })}
                          className={`px-3 py-2 text-sm ${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger}`}
                        >
                          作废草稿
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {['sending', 'unknown', 'rejected'].includes(preview.status) && (
                  <p className={`rounded-lg px-3 py-2 text-sm ${uiSurfaces.statusWarning}`}>
                    请先核对邮件服务商记录；系统不会自动重发这封信函。
                  </p>
                )}
                {previewResult && (
                  <p className={`text-xs ${uiSurfaces.mutedText}`}>
                    服务商记录：{previewResult.providerMessageId || previewResult.error || '暂无回执'}
                  </p>
                )}
              </section>
            )}
          </div>
        )}

        {activeTab === 'contacts' && rights.canReadLetters && (
          <BusinessLetterContacts
            canSelect={rights.canSend}
            onChanged={(updated) => {
              if (contact?.id === updated.id) {
                const usable = updated.enabled && Boolean(updated.email);
                setContact(usable ? updated : null);
                setTo(usable ? updated.email : '');
                setFields((current) => ({ ...current, salutation: usable ? updated.salutation || `${updated.contactName}：` : '' }));
              }
              invalidate();
            }}
            onSelect={handleSelectContact}
          />
        )}

        {activeTab === 'templates' && (
          <section className={`${uiSurfaces.panel} space-y-4 rounded-[var(--brand-border-radius-lg)] p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className={`font-medium ${uiSurfaces.titleText}`}>信函模板</h2>
              {rights.canManage && (
                <div className="flex flex-wrap gap-2">
                  {LETTER_STARTERS.map((starter) => (
                    <button
                      key={starter.name}
                      type="button"
                      className={buttonClass}
                      onClick={() => {
                        setEditor({ ...starter });
                        setTemplatePreview(null);
                        invalidate();
                      }}
                    >
                      新增{starter.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className={`text-sm ${uiSurfaces.textSecondary}`}>
              先保存并启用模板，再用于发函。模板修改会要求尚未发送的信函重新预览确认。
            </p>
            {!templates.length && <p className={`text-sm ${uiSurfaces.mutedText}`}>暂无模板，请有内容管理权限的管理员创建。</p>}
            <ul className="divide-y divide-[var(--surface-border)]">
              {templates.map((template) => (
                <li key={template.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className={`font-medium ${uiSurfaces.titleText}`}>
                      {template.name}{' '}
                      <span className={`text-xs ${uiSurfaces.mutedText}`}>
                        第 {template.revision} 版 · {template.enabled ? '已启用' : '已停用'}
                      </span>
                    </p>
                    <p className={`text-sm ${uiSurfaces.textSecondary}`}>{template.subject}</p>
                  </div>
                  <div className="flex gap-2">
                    {rights.canSend && (
                      <button
                        type="button"
                        disabled={!template.enabled}
                        className={buttonClass}
                        onClick={() => {
                          setTemplateId(template.id);
                          setEditor(null);
                          invalidate();
                          setActiveTab('compose');
                        }}
                      >
                        调用模板
                      </button>
                    )}
                    {rights.canManage && (
                      <button
                        type="button"
                        className={buttonClass}
                        onClick={() => {
                          setEditor({ ...template });
                          setTemplatePreview(null);
                          invalidate();
                        }}
                      >
                        编辑
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {editor && (
              <form
                className="space-y-3 border-t border-[var(--surface-border)] pt-4"
                onChange={() => setTemplatePreview(null)}
                onSubmit={(event) => {
                  event.preventDefault();
                  void operation(async () => {
                    const data = await post('/api/admin/business-letter-templates', editor);
                    setEditor(null);
                    invalidate();
                    await loadTemplates();
                    setNotice(`已保存“${data.template.name}”第 ${data.template.revision} 版，${data.template.enabled ? '已启用' : '暂未启用'}。`);
                  });
                }}
              >
                <label className={`block text-sm ${uiSurfaces.titleText}`}>
                  模板名称
                  <input className={`mt-1 ${inputClass}`} required maxLength={80} value={editor.name} onChange={(e) => setEditor({ ...editor, name: e.target.value })} />
                </label>
                <label className={`block text-sm ${uiSurfaces.titleText}`}>
                  邮件主题
                  <input className={`mt-1 ${inputClass}`} required maxLength={200} value={editor.subject} onChange={(e) => setEditor({ ...editor, subject: e.target.value })} />
                </label>
                <label className={`block text-sm ${uiSurfaces.titleText}`}>
                  信函正文
                  <textarea className={`mt-1 ${uiSurfaces.input} w-full p-2 text-sm`} rows={14} required maxLength={16000} value={editor.body} onChange={(e) => setEditor({ ...editor, body: e.target.value })} />
                </label>
                <p className={`text-xs ${uiSurfaces.mutedText}`}>
                  可插入字段：{Object.entries(LETTER_FIELDS).map(([key, label]) => `${label} {{${key}}}`).join('；')}。无需填写 HTML。
                </p>
                <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm ${uiSurfaces.titleText}`}>
                  <input type="checkbox" checked={editor.enabled} onChange={(e) => setEditor({ ...editor, enabled: e.target.checked })} className="h-4 w-4 rounded border-[var(--surface-border)]" />
                  保存后启用
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={() =>
                      void operation(async () => {
                        const data = await post('/api/admin/business-letter-templates', { ...editor, action: 'preview' });
                        setTemplatePreview(data.message);
                      })
                    }
                  >
                    预览样式
                  </button>
                  <button type="submit" className={primaryButtonClass}>保存模板</button>
                  <button type="button" className={buttonClass} onClick={() => setEditor(null)}>取消</button>
                </div>
                {templatePreview && (
                  <div className="space-y-2">
                    <p className={`text-xs ${uiSurfaces.mutedText}`}>示例内容，仅预览样式，不保存或发送。</p>
                    <iframe
                      title="模板样式预览"
                      sandbox=""
                      referrerPolicy="no-referrer"
                      srcDoc={templatePreview.html}
                      style={{ backgroundColor: '#ffffff' }}
                      className="h-[620px] w-full rounded-lg border border-[var(--surface-border)]"
                    />
                    <details>
                      <summary className={`cursor-pointer text-sm ${uiSurfaces.textSecondary}`}>纯文本</summary>
                      <pre className={`mt-2 whitespace-pre-wrap text-sm ${uiSurfaces.text}`}>{templatePreview.text}</pre>
                    </details>
                  </div>
                )}
              </form>
            )}
          </section>
        )}
      </fieldset>

      <AdminDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width="xl"
        title={drawerLetter ? `信函详情 · ${drawerLetter.businessReference}` : '信函详情'}
        subtitle={
          drawerLetter
            ? `${LETTER_STATUS_LABELS[drawerLetter.status] || drawerLetter.status} · ${drawerLetter.origin === 'worker' ? 'AI 专员自动准备' : '人工准备'} · ${formatDateTime(drawerLetter.createdAt)}`
            : undefined
        }
      >
        {drawerLoading ? (
          <div className={`flex items-center justify-center py-12 ${uiSurfaces.mutedText}`}>
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : drawerLetter && drawerSnapshot ? (
          <div className="space-y-4 text-sm">
            <dl className={`grid gap-2 rounded-lg bg-[var(--surface-muted)] p-3 text-sm ${uiSurfaces.text}`}>
              <div>发件人：{drawerSnapshot.message.from}</div>
              <div>回复地址：{drawerSnapshot.message.replyTo}</div>
              <div>唯一收件人：{drawerSnapshot.message.to.join('、')}（无抄送或密送）</div>
              <div>主题：{drawerSnapshot.message.subject}</div>
              <div className="tabular-nums">
                业务编号：{drawerLetter.businessReference} · 模板第 {drawerLetter.templateRevision} 版
              </div>
            </dl>
            {drawerSnapshot.source && (
              <p className={`text-sm tabular-nums ${uiSurfaces.textSecondary}`}>
                已关联原询价：{drawerSnapshot.source.scope.brand} {drawerSnapshot.source.scope.catalogNumber} × {drawerSnapshot.source.scope.quantity}
              </p>
            )}
            {drawerSnapshot.contact && (
              <p className={`text-sm tabular-nums ${uiSurfaces.textSecondary}`}>
                收件联系人：{drawerSnapshot.contact.companyName} · {drawerSnapshot.contact.contactName} · 第 {drawerSnapshot.contact.revision} 版
              </p>
            )}
            <iframe
              title="信函详情 HTML 预览"
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={drawerSnapshot.message.html}
              style={{ backgroundColor: '#ffffff' }}
              className="h-[520px] w-full rounded-lg border border-[var(--surface-border)]"
            />
            <details>
              <summary className={`cursor-pointer text-sm ${uiSurfaces.textSecondary}`}>纯文本版本</summary>
              <pre className={`mt-2 whitespace-pre-wrap text-sm ${uiSurfaces.text}`}>{drawerSnapshot.message.text}</pre>
            </details>
            {['sending', 'unknown', 'rejected'].includes(drawerLetter.status) && (
              <p className={`rounded-lg px-3 py-2 text-sm ${uiSurfaces.statusWarning}`}>
                请先核对邮件服务商记录；系统不会自动重发这封信函。
              </p>
            )}
            {(drawerResult || drawerReceipt) && (() => {
              const receiptMessageId = drawerReceipt?.providerMessageId || drawerResult?.providerMessageId || null;
              const webhookStatus = drawerReceipt?.webhookStatus || null;
              const webhookTone = webhookStatus ? (MAIL_WEBHOOK_BADGE_TONES[webhookStatus] ?? 'default') : null;
              const canJumpToTrace = Boolean(
                onInspectMailTrace
                && (receiptMessageId || ['accepted', 'sending', 'unknown', 'rejected'].includes(drawerLetter.status)),
              );
              return (
                <section className={`space-y-2 rounded-[var(--brand-border-radius-lg)] border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3.5 text-xs ${uiSurfaces.text}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>投递回执</h3>
                      {webhookStatus && webhookTone ? (
                        <span className={`${uiSurfaces.semantic.badge[webhookTone]} ${workbenchBadgeText}`}>
                          送达：{MAIL_WEBHOOK_LABELS[webhookStatus] || webhookStatus}
                        </span>
                      ) : drawerLetter.status === 'accepted' ? (
                        <span className={`${uiSurfaces.semantic.badge.info} ${workbenchBadgeText}`}>
                          等待 Webhook 回执
                        </span>
                      ) : null}
                    </div>
                    {canJumpToTrace && (
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = drawerLetter.id;
                          setDrawerOpen(false);
                          onInspectMailTrace?.({
                            q: receiptMessageId || '',
                            targetType: 'BusinessLetterDraft',
                            targetId,
                          });
                        }}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 text-xs font-medium sm:min-h-[34px] ${uiSurfaces.button} ${workbenchControl}`}
                      >
                        查看全站发信轨迹
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <div className={`space-y-1 tabular-nums ${uiSurfaces.textSecondary}`}>
                    <div>
                      Resend Message ID：
                      <span className={`break-all font-mono ${uiSurfaces.titleText}`}>
                        {receiptMessageId || drawerResult?.error || '暂无回执'}
                      </span>
                    </div>
                    {drawerReceipt?.webhookUpdatedAt && (
                      <div>最近回执时间：{formatDateTime(drawerReceipt.webhookUpdatedAt)}</div>
                    )}
                    {drawerReceipt?.webhookDetail && (
                      <div className={webhookStatus === 'clicked' ? uiSurfaces.textSecondary : 'text-[var(--brand-color-error-text)]'}>
                        回执说明：{drawerReceipt.webhookDetail}
                      </div>
                    )}
                  </div>
                </section>
              );
            })()}
            {rights.canSend && ['draft', 'approved'].includes(drawerLetter.status) && (
              <div className="space-y-3 border-t border-[var(--surface-border)] pt-4">
                <label className={`inline-flex min-h-11 cursor-pointer items-start gap-2 text-sm ${uiSurfaces.titleText}`}>
                  <input
                    type="checkbox"
                    checked={drawerConfirmed}
                    onChange={(e) => setDrawerConfirmed(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-[var(--surface-border)]"
                  />
                  我已核对本次收件人、完整内容及业务授权，确认发送这封信函。
                </label>
                <div className="flex flex-wrap justify-end gap-2">
                  {drawerLetter.status === 'draft' && (
                    <button
                      type="button"
                      onClick={() => setCancelTarget({ id: drawerLetter.id, reference: drawerLetter.businessReference })}
                      className={`px-3 py-2 text-sm ${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger}`}
                    >
                      作废草稿
                    </button>
                  )}
                  <button
                    type="button"
                    className={primaryButtonClass}
                    disabled={!drawerConfirmed || busy}
                    onClick={() =>
                      void operation(async () => {
                        const data = await post('/api/admin/business-letters', {
                          action: 'send',
                          id: drawerLetter.id,
                          approvalHash: drawerLetter.approvalHash,
                          confirm: true,
                        });
                        setDrawerLetter(data.letter);
                        setDrawerConfirmed(false);
                        await loadLetters();
                        setNotice(LETTER_STATUS_LABELS[data.letter.status] || '请核对发送结果');
                      })
                    }
                  >
                    确认并发送
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className={`text-sm ${uiSurfaces.mutedText}`}>暂无可显示的信函详情。</p>
        )}
      </AdminDrawer>

      <AdminConfirmDialog
        open={cancelTarget !== null}
        title={cancelTarget ? `确认作废「${cancelTarget.reference}」草稿？` : '确认作废草稿？'}
        description="作废后该草稿将从待发清单移除（不会影响已确认或已发送的历史记录），并记录审计流水。"
        tone="danger"
        confirmLabel="确认作废"
        loading={busy}
        reason={{ label: '作废原因（可选）', placeholder: '例如：供应商已通过新版本重新询价', required: false }}
        onCancel={() => setCancelTarget(null)}
        onConfirm={(reasonText) => {
          if (!cancelTarget) return;
          const target = cancelTarget;
          setCancelTarget(null);
          void executeCancel(target, reasonText);
        }}
      />
    </div>
  );
}
