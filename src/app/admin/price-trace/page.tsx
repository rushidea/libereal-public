'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type PointerEvent,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Crop,
  Download,
  Fingerprint,
  Lock,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Search,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  AdminPageHeader,
  AdminStatCards,
  type AdminStatCard,
} from '@/components/admin/workbench';
import {
  workbenchControl,
  workbenchPrimaryHover,
  workbenchSelected,
} from '@/components/admin/workbench/workbench-styles';
import {
  cropRgba,
  decodePriceTraceFromRgba,
  renderForensicVisualRgba,
  warpPerspectiveRgba,
  type ForensicVisualMode,
  type ForensicsDecodeResult,
  type Point2D,
  type RectRegion,
  type RgbaImage,
} from '@/lib/price-trace/forensics-decoder';
import { uiSurfaces } from '@/lib/ui-surfaces';

type RegionToolMode = 'auto' | 'roi' | 'perspective';
type MoirePassesOption = 0 | 1 | 2;

interface BrokenTraceBlock {
  seq: number;
  reason: string;
}

interface LedgerIntegrityReport {
  intact: boolean;
  keyRingConfigured: boolean;
  chain: {
    intact: boolean;
    totalChecked: number;
    firstBrokenSeq: number | null;
    brokenEntries: BrokenTraceBlock[];
  };
  anchorsChecked: number;
  brokenAnchors: Array<{ anchorDate: string; reason: string }>;
  latestSeq: number;
  unanchoredCount: number;
}

interface PriceTraceAnchorRow {
  id: string;
  anchorDate: string;
  fromSeq: number;
  toSeq: number;
  entryCount: number;
  merkleRoot: string;
  prevAnchorHash: string;
  anchorHash: string;
  keyVersion: number;
  externalProofType: string;
  status: string;
  createdAt: string;
}

interface TamperEventRow {
  id: string;
  userId: string | null;
  user: { id: string; name: string | null; email: string } | null;
  ip: string | null;
  userAgent: string | null;
  metadata: string | null;
  createdAt: string;
}

interface OverviewPayload {
  enabled: boolean;
  keyRingConfigured: boolean;
  blueDeltaB: number;
  anchorMode: string;
  integrity: LedgerIntegrityReport;
  anchors: PriceTraceAnchorRow[];
  tamperEvents: TamperEventRow[];
}

interface MerkleProofStep {
  position: 'left' | 'right';
  hash: string;
}

interface LookupTraceMatch {
  matchedCode8: string;
  matchedSalt: string;
  distance: number;
  entry: {
    id: string;
    seq: number;
    masterCode: string;
    userId: string | null;
    userEmailSnapshot: string | null;
    userNameSnapshot: string | null;
    sessionId: string | null;
    organizationId: string | null;
    isFormalMember: boolean;
    routePath: string;
    resourceType: string;
    resourceId: string | null;
    priceFingerprint: string | null;
    ip: string | null;
    prevHash: string;
    recordHash: string;
    keyVersion: number;
    createdAt: string;
    expiresAt: string;
  };
  currentUser: {
    id: string;
    name: string | null;
    email: string;
    phone: string | null;
    institution: string | null;
    tier: string;
    approvalStatus: string;
    isFrozen: boolean;
    isBlacklisted: boolean;
  } | null;
  blockValid: boolean;
  blockErrors: string[];
  merkleEvidence: {
    anchorDate: string;
    merkleRoot: string;
    anchorHash: string;
    externalProofType: string;
    proof: MerkleProofStep[];
    proofValid: boolean;
  } | null;
}

interface LookupTraceResponse {
  mode: 'exact' | 'crc_fallback' | 'fuzzy' | 'invalid';
  normalizedQuery: string;
  validCrc: boolean | null;
  keyRingConfigured: boolean;
  matches: LookupTraceMatch[];
}

interface BatchLookupTraceResponse {
  queriedCodes: string[];
  keyRingConfigured: boolean;
  matches: LookupTraceMatch[];
}

const MAX_FORENSIC_DIMENSION = 2400;

async function requestOverviewPayload(signal?: AbortSignal) {
  const res = await fetch('/api/admin/price-trace?view=overview', {
    cache: 'no-store',
    signal,
  });
  const data = (await res.json()) as OverviewPayload & { error?: string };
  return { ok: res.ok, data };
}

const LOOKUP_MODE_LABELS: Record<LookupTraceResponse['mode'], { label: string; tone: keyof typeof uiSurfaces.semantic.badge }> = {
  exact: { label: 'CRC-5 精确命中', tone: 'success' },
  crc_fallback: { label: 'CRC-5 纠错召回（1位误差/邻位换位）', tone: 'warning' },
  fuzzy: { label: '通配符 / 模糊召回', tone: 'info' },
  invalid: { label: '编码无效或长度不足', tone: 'error' },
};

const SEAL_REASON_LABELS: Record<string, string> = {
  disabled: '价格溯源尚未启用（PRICE_TRACE_ENABLED != true）',
  no_key_ring: '缺少有效 HMAC 密钥（请配置 PRICE_TRACE_HMAC_KEY_V1 等环境变量）',
  already_sealed: '该 UTC+8 日期已完成区块封存，无需重复操作',
  no_entries: '当前没有待封存的新追踪记录',
};

const ALERT_TONE_CLASSES = {
  error: 'border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] text-[var(--brand-color-error-text)]',
  warning: 'border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] text-[var(--brand-color-warning-text)]',
  info: 'border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] text-[var(--brand-color-info-text)]',
  success: 'border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]',
} as const;

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('zh-CN', {
      hour12: false,
      timeZone: 'Asia/Shanghai',
    });
  } catch {
    return iso;
  }
}

function shortHash(hash: string, prefix = 12, suffix = 8): string {
  if (!hash || hash.length <= prefix + suffix + 3) return hash;
  return `${hash.slice(0, prefix)}...${hash.slice(-suffix)}`;
}

function parseTamperMetadata(raw: string | null): {
  routePath: string;
  tamperReason: string;
  masterCode: string;
} {
  if (!raw) {
    return { routePath: '-', tamperReason: '-', masterCode: '' };
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      routePath: typeof parsed.routePath === 'string' && parsed.routePath ? parsed.routePath : '-',
      tamperReason:
        typeof parsed.tamperReason === 'string' && parsed.tamperReason ? parsed.tamperReason : '-',
      masterCode: typeof parsed.masterCode === 'string' ? parsed.masterCode : '',
    };
  } catch {
    return { routePath: '-', tamperReason: raw.slice(0, 80), masterCode: '' };
  }
}

function getImageCoordsFromPointer(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
): Point2D {
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
  const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
  return {
    x: Math.max(0, Math.min(canvas.width, (clientX - rect.left) * scaleX)),
    y: Math.max(0, Math.min(canvas.height, (clientY - rect.top) * scaleY)),
  };
}

function drawRgbaToCanvas(canvas: HTMLCanvasElement, rgba: RgbaImage) {
  canvas.width = rgba.width;
  canvas.height = rgba.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const imgData = ctx.createImageData(rgba.width, rgba.height);
  imgData.data.set(rgba.data);
  ctx.putImageData(imgData, 0, 0);
  return ctx;
}

const CHANNEL_DISPLAY_LABELS: Record<'chromaB' | 'chromaRG' | 'lumaY' | 'blueOnly', string> = {
  chromaB: '蓝黄通道差 (chromaB)',
  chromaRG: '绿红防过曝通道 (chromaRG)',
  lumaY: '自适应亮度高通 (lumaY)',
  blueOnly: '纯蓝通道 (blueOnly)',
};

const PERSPECTIVE_CORNER_LABELS = ['1 左上', '2 右上', '3 右下', '4 左下'] as const;

interface TraceMatchCardProps {
  match: LookupTraceMatch;
  keyPrefix: string;
  copiedId: string | null;
  onCopyJson: (id: string, payload: unknown) => Promise<void>;
}

function TraceMatchCard({ match, keyPrefix, copiedId, onCopyJson }: TraceMatchCardProps) {
  const evidencePayload = {
    matchedCode8: match.matchedCode8,
    matchedSalt: match.matchedSalt,
    distance: match.distance,
    blockValid: match.blockValid,
    blockErrors: match.blockErrors,
    entry: match.entry,
    currentUser: match.currentUser,
    merkleEvidence: match.merkleEvidence,
  };
  const copyKey = `${keyPrefix}-${match.entry.id}`;

  return (
    <article
      className={`rounded-brand-lg border p-4 sm:p-5 ${uiSurfaces.border} ${uiSurfaces.panelStrong}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--brand-color-border-secondary)] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`font-mono text-base font-medium tabular-nums ${uiSurfaces.titleText}`}>
            {match.matchedCode8}
          </span>
          <span
            className={
              match.distance === 0 ? uiSurfaces.semantic.badge.success : uiSurfaces.semantic.badge.warning
            }
          >
            {match.distance === 0 ? '精确命中' : `纠错距离 ${match.distance}`}
          </span>
          <span
            className={match.blockValid ? uiSurfaces.semantic.badge.success : uiSurfaces.semantic.badge.error}
          >
            {match.blockValid ? 'HMAC 区块完整' : `区块异常: ${match.blockErrors.join(', ')}`}
          </span>
        </div>
        <div className={`flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
          <span>区块 #{match.entry.seq}</span>
          <span>·</span>
          <span>主码 {match.entry.masterCode}</span>
          <span>·</span>
          <span>Salt {match.matchedSalt}</span>
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-brand bg-[var(--brand-color-bg-subtle)] p-3">
          <p className={`text-xs font-medium ${uiSurfaces.textSecondary}`}>访问时账号快照</p>
          <dl className="mt-2 space-y-1 text-xs">
            <div className="flex justify-between gap-2">
              <dt className={uiSurfaces.textQuaternary}>姓名</dt>
              <dd className={`font-medium ${uiSurfaces.titleText}`}>
                {match.entry.userNameSnapshot || '-'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className={uiSurfaces.textQuaternary}>邮箱</dt>
              <dd className="font-mono break-all">{match.entry.userEmailSnapshot || '-'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className={uiSurfaces.textQuaternary}>用户 ID</dt>
              <dd className="font-mono break-all">{match.entry.userId || '-'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className={uiSurfaces.textQuaternary}>正式会员</dt>
              <dd>{match.entry.isFormalMember ? '是' : '否'}</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-brand bg-[var(--brand-color-bg-subtle)] p-3">
          <p className={`text-xs font-medium ${uiSurfaces.textSecondary}`}>当前账户档案状态</p>
          {match.currentUser ? (
            <dl className="mt-2 space-y-1 text-xs">
              <div className="flex justify-between gap-2">
                <dt className={uiSurfaces.textQuaternary}>用户 / 单位</dt>
                <dd className={`text-right font-medium ${uiSurfaces.titleText}`}>
                  {match.currentUser.name || match.currentUser.email}
                  {match.currentUser.institution ? ` · ${match.currentUser.institution}` : ''}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className={uiSurfaces.textQuaternary}>手机号</dt>
                <dd className="font-mono tabular-nums">{match.currentUser.phone || '-'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className={uiSurfaces.textQuaternary}>等级 / 审批</dt>
                <dd>
                  {match.currentUser.tier} · {match.currentUser.approvalStatus}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className={uiSurfaces.textQuaternary}>风控状态</dt>
                <dd
                  className={
                    match.currentUser.isFrozen || match.currentUser.isBlacklisted
                      ? 'text-[var(--brand-color-error-text)]'
                      : 'text-[var(--brand-color-success-text)]'
                  }
                >
                  {match.currentUser.isBlacklisted
                    ? '已拉黑'
                    : match.currentUser.isFrozen
                      ? '已冻结'
                      : '正常'}
                </dd>
              </div>
            </dl>
          ) : (
            <p className={`mt-2 text-xs ${uiSurfaces.textSecondary}`}>关联账户已被删除或不可见</p>
          )}
        </div>

        <div className="rounded-brand bg-[var(--brand-color-bg-subtle)] p-3">
          <p className={`text-xs font-medium ${uiSurfaces.textSecondary}`}>页面访问上下文</p>
          <dl className="mt-2 space-y-1 text-xs">
            <div className="flex justify-between gap-2">
              <dt className={uiSurfaces.textQuaternary}>访问路径</dt>
              <dd className="font-mono break-all text-right">{match.entry.routePath}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className={uiSurfaces.textQuaternary}>资源定位</dt>
              <dd className="font-mono text-right">
                {match.entry.resourceType}
                {match.entry.resourceId ? ` / ${match.entry.resourceId}` : ''}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className={uiSurfaces.textQuaternary}>来源 IP</dt>
              <dd className="font-mono tabular-nums">{match.entry.ip || '-'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className={uiSurfaces.textQuaternary}>签发 / 复用窗</dt>
              <dd className="text-right tabular-nums">
                {formatDateTime(match.entry.createdAt)} → {formatDateTime(match.entry.expiresAt)}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <div className={`mt-4 rounded-brand border bg-[var(--brand-color-bg-subtle)] p-3.5 ${uiSurfaces.border}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className={`text-xs font-medium ${uiSurfaces.titleText}`}>
              区块链存证 &amp; Merkle 证明（密钥版本 v{match.entry.keyVersion}）
            </p>
            <p className={`font-mono text-[11px] break-all ${uiSurfaces.textSecondary}`}>
              recordHash: {match.entry.recordHash}
            </p>
            <p className={`font-mono text-[11px] break-all ${uiSurfaces.textQuaternary}`}>
              prevHash: {match.entry.prevHash}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void onCopyJson(copyKey, evidencePayload)}
              className={`${uiSurfaces.buttonSecondary} ${workbenchControl} px-3.5 text-xs`}
            >
              <Copy className="h-3.5 w-3.5" />
              {copiedId === copyKey ? '已复制 JSON' : '复制证据 JSON'}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadJsonFile(
                  `price-trace-evidence-seq${match.entry.seq}-${match.matchedCode8}.json`,
                  evidencePayload,
                )
              }
              className={`${uiSurfaces.buttonSecondary} ${workbenchControl} px-3.5 text-xs`}
            >
              <Download className="h-3.5 w-3.5" />
              下载证明 JSON
            </button>
          </div>
        </div>

        {match.merkleEvidence ? (
          <div className="mt-3 border-t border-[var(--brand-color-border-secondary)] pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={
                  match.merkleEvidence.proofValid
                    ? uiSurfaces.semantic.badge.success
                    : uiSurfaces.semantic.badge.error
                }
              >
                {match.merkleEvidence.proofValid ? 'Merkle 路径验证通过' : 'Merkle 路径校验失败'}
              </span>
              <span className={uiSurfaces.textSecondary}>
                锚定日期：{match.merkleEvidence.anchorDate} · 模式：{match.merkleEvidence.externalProofType}
              </span>
            </div>
            <p className={`mt-1.5 font-mono text-[11px] break-all ${uiSurfaces.textSecondary}`}>
              merkleRoot: {match.merkleEvidence.merkleRoot}
            </p>
            <details className="mt-2">
              <summary className={`cursor-pointer text-xs font-medium ${uiSurfaces.textInteractive}`}>
                查看 Merkle 证明路径（{match.merkleEvidence.proof.length} 步）
              </summary>
              <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                {JSON.stringify(match.merkleEvidence, null, 2)}
              </pre>
            </details>
          </div>
        ) : (
          <p className={`mt-2 text-xs ${uiSurfaces.textSecondary}`}>
            该记录尚未进入当日 UTC+8 封存批次；目前仅受实时 HMAC-SHA256 前后链接哈希链保护。
          </p>
        )}
      </div>
    </article>
  );
}

function downloadJsonFile(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export default function AdminPriceTracePage() {
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<LookupTraceResponse | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [verifyingChain, setVerifyingChain] = useState(false);
  const [verifyReport, setVerifyReport] = useState<LedgerIntegrityReport | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [sealing, setSealing] = useState(false);
  const [sealFeedback, setSealFeedback] = useState<{ tone: 'success' | 'info' | 'error'; text: string } | null>(null);

  // Client-only Local Forensics & 2D Lattice Auto-Decoder state
  const [forensicFileName, setForensicFileName] = useState<string | null>(null);
  const [forensicDimensions, setForensicDimensions] = useState<{ width: number; height: number } | null>(null);
  const [visualMode, setVisualMode] = useState<ForensicVisualMode>('local-chroma');
  const [forensicGain, setForensicGain] = useState(16);
  const [forensicInvert, setForensicInvert] = useState(true);
  const [moireSmoothPasses, setMoireSmoothPasses] = useState<MoirePassesOption>(1);
  const [forensicView, setForensicView] = useState<'split' | 'extracted'>('split');
  const [forensicError, setForensicError] = useState<string | null>(null);
  const [draggingFile, setDraggingFile] = useState(false);

  // Region selection / 4-corner perspective correction & auto-decode state
  const [regionTool, setRegionTool] = useState<RegionToolMode>('auto');
  const [roiRect, setRoiRect] = useState<RectRegion | null>(null);
  const [roiDragStart, setRoiDragStart] = useState<Point2D | null>(null);
  const [perspectivePts, setPerspectivePts] = useState<Point2D[]>([]);
  const [rectifiedActive, setRectifiedActive] = useState(false);
  const [decodingWatermark, setDecodingWatermark] = useState(false);
  const [decodeResult, setDecodeResult] = useState<ForensicsDecodeResult | null>(null);
  const [autoLookupLoading, setAutoLookupLoading] = useState(false);
  const [autoLookupResult, setAutoLookupResult] = useState<BatchLookupTraceResponse | null>(null);
  const [autoLookupError, setAutoLookupError] = useState<string | null>(null);

  const baseSourceRgbaRef = useRef<RgbaImage | null>(null);
  const workingRgbaRef = useRef<RgbaImage | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const forensicCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const decodeRunSeqRef = useRef(0);
  const autoLookupAbortRef = useRef<AbortController | null>(null);

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const { ok, data } = await requestOverviewPayload();
      if (!ok) {
        setOverviewError(data.error || '加载价格溯源概览失败');
        return;
      }
      setOverview(data);
    } catch {
      setOverviewError('网络异常，无法获取价格溯源概览');
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    requestOverviewPayload(controller.signal)
      .then(({ ok, data }) => {
        if (controller.signal.aborted) return;
        if (!ok) {
          setOverviewError(data.error || '加载价格溯源概览失败');
          return;
        }
        setOverviewError(null);
        setOverview(data);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setOverviewError('网络异常，无法获取价格溯源概览');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingOverview(false);
        }
      });
    return () => controller.abort();
  }, []);

  const runLookup = useCallback(async (targetQuery: string) => {
    const trimmed = targetQuery.trim();
    if (!trimmed) {
      setLookupError('请输入 8 位追溯编码或 6 位主批次码');
      return;
    }
    setSearching(true);
    setLookupError(null);
    try {
      const res = await fetch(`/api/admin/price-trace?view=lookup&q=${encodeURIComponent(trimmed)}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as LookupTraceResponse & { error?: string };
      if (!res.ok) {
        setLookupError(data.error || '反查请求失败');
        return;
      }
      setLookupResult(data);
    } catch {
      setLookupError('网络异常，反查失败');
    } finally {
      setSearching(false);
    }
  }, []);

  const handleLookupSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runLookup(query);
  };

  const handleCopyJson = async (id: string, payload: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    } catch {
      setLookupError('浏览器未授予剪贴板权限，请使用下载证明按钮');
    }
  };

  const handleVerifyChain = async () => {
    setVerifyingChain(true);
    setVerifyError(null);
    try {
      const res = await fetch('/api/admin/price-trace?view=verify-chain', { cache: 'no-store' });
      const data = (await res.json()) as LedgerIntegrityReport & { error?: string };
      if (!res.ok) {
        setVerifyError(data.error || '链完整性校验失败');
        return;
      }
      setVerifyReport(data);
      setOverview((prev) => (prev ? { ...prev, integrity: data } : prev));
    } catch {
      setVerifyError('网络异常，链完整性校验失败');
    } finally {
      setVerifyingChain(false);
    }
  };

  const handleSealNow = async () => {
    setSealing(true);
    setSealFeedback(null);
    try {
      const res = await fetch('/api/admin/price-trace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seal-now' }),
      });
      const data = (await res.json()) as {
        sealed?: boolean;
        reason?: string | null;
        anchor?: PriceTraceAnchorRow | null;
        error?: string;
      };
      if (!res.ok) {
        setSealFeedback({ tone: 'error', text: data.error || '封存失败' });
        return;
      }
      if (data.sealed && data.anchor) {
        setSealFeedback({
          tone: 'success',
          text: `已封存 ${data.anchor.anchorDate} 区块（序号 ${data.anchor.fromSeq}–${data.anchor.toSeq}，共 ${data.anchor.entryCount} 条）`,
        });
        await fetchOverview();
      } else {
        const msg = (data.reason && SEAL_REASON_LABELS[data.reason]) || '当前无需重复封存';
        setSealFeedback({ tone: 'info', text: msg });
      }
    } catch {
      setSealFeedback({ tone: 'error', text: '网络异常，封存请求失败' });
    } finally {
      setSealing(false);
    }
  };

  const renderForensicOutput = useCallback(() => {
    const working = workingRgbaRef.current;
    const forensicCanvas = forensicCanvasRef.current;
    const originalCanvas = originalCanvasRef.current;
    if (!working || !forensicCanvas) return;

    if (originalCanvas) {
      const origCtx = drawRgbaToCanvas(originalCanvas, working);
      if (origCtx) {
        const strokeWidth = Math.max(2, Math.round(working.width / 360));
        if (regionTool === 'roi' && roiRect && (roiRect.width > 4 || roiRect.height > 4)) {
          origCtx.save();
          origCtx.fillStyle = 'rgba(16, 185, 129, 0.16)';
          origCtx.strokeStyle = '#10b981';
          origCtx.lineWidth = strokeWidth;
          origCtx.setLineDash([strokeWidth * 3, strokeWidth * 2]);
          origCtx.fillRect(roiRect.x, roiRect.y, roiRect.width, roiRect.height);
          origCtx.strokeRect(roiRect.x, roiRect.y, roiRect.width, roiRect.height);
          origCtx.restore();
        } else if (regionTool === 'perspective' && perspectivePts.length > 0) {
          origCtx.save();
          origCtx.strokeStyle = '#10b981';
          origCtx.lineWidth = strokeWidth;
          origCtx.beginPath();
          perspectivePts.forEach((pt, idx) => {
            if (idx === 0) origCtx.moveTo(pt.x, pt.y);
            else origCtx.lineTo(pt.x, pt.y);
          });
          if (perspectivePts.length === 4) {
            origCtx.closePath();
            origCtx.fillStyle = 'rgba(16, 185, 129, 0.14)';
            origCtx.fill();
          }
          origCtx.stroke();

          const radius = Math.max(10, Math.round(working.width / 75));
          origCtx.font = `600 ${Math.max(11, Math.round(radius * 1.1))}px ui-monospace, monospace`;
          origCtx.textAlign = 'center';
          origCtx.textBaseline = 'middle';
          perspectivePts.forEach((pt, idx) => {
            origCtx.beginPath();
            origCtx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
            origCtx.fillStyle = '#047857';
            origCtx.fill();
            origCtx.lineWidth = 2;
            origCtx.strokeStyle = '#ffffff';
            origCtx.stroke();
            origCtx.fillStyle = '#ffffff';
            origCtx.fillText(String(idx + 1), pt.x, pt.y + 0.5);
          });
          origCtx.restore();
        }
      }
    }

    const processed = renderForensicVisualRgba(working, {
      mode: visualMode,
      gain: forensicGain,
      invert: forensicInvert,
      moireSmoothPasses,
    });
    drawRgbaToCanvas(forensicCanvas, processed);
  }, [
    visualMode,
    forensicGain,
    forensicInvert,
    moireSmoothPasses,
    regionTool,
    roiRect,
    perspectivePts,
  ]);

  useEffect(() => {
    if (!forensicDimensions) return;
    const rafId = window.requestAnimationFrame(() => {
      renderForensicOutput();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [forensicDimensions, forensicView, renderForensicOutput]);

  useEffect(() => {
    return () => {
      autoLookupAbortRef.current?.abort();
    };
  }, []);

  const triggerBatchLookup = useCallback(
    async (codes: string[], runId: number) => {
      if (codes.length === 0) return;
      autoLookupAbortRef.current?.abort();
      const controller = new AbortController();
      autoLookupAbortRef.current = controller;

      setAutoLookupLoading(true);
      setAutoLookupError(null);
      try {
        const res = await fetch('/api/admin/price-trace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ action: 'batch-lookup', codes }),
        });
        const data = (await res.json()) as BatchLookupTraceResponse & { error?: string };
        if (controller.signal.aborted || decodeRunSeqRef.current !== runId) return;
        if (!res.ok) {
          setAutoLookupError(data.error || '自动反查区块链台账失败');
          return;
        }
        setAutoLookupResult(data);
        if (data.matches.length > 0) {
          setQuery(data.matches[0].entry.masterCode);
        }
      } catch {
        if (controller.signal.aborted || decodeRunSeqRef.current !== runId) return;
        setAutoLookupError('网络异常，自动反查台账失败');
      } finally {
        if (!controller.signal.aborted && decodeRunSeqRef.current === runId) {
          setAutoLookupLoading(false);
        }
      }
    },
    [],
  );

  const runAutoDecodeAndLookup = useCallback(
    (
      targetRgba: RgbaImage,
      options?: { moirePasses?: MoirePassesOption; forceCameraSearch?: boolean },
    ) => {
      const runId = ++decodeRunSeqRef.current;
      autoLookupAbortRef.current?.abort();
      setDecodingWatermark(true);
      setDecodeResult(null);
      setAutoLookupResult(null);
      setAutoLookupError(null);
      setAutoLookupLoading(false);

      const effectivePasses = options?.moirePasses ?? moireSmoothPasses;

      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          if (decodeRunSeqRef.current !== runId) return;
          const decoded = decodePriceTraceFromRgba(targetRgba, {
            moireSmoothPasses: effectivePasses,
            forceCameraSearch: options?.forceCameraSearch,
          });
          if (decodeRunSeqRef.current !== runId) return;
          setDecodeResult(decoded);
          setDecodingWatermark(false);

          const verifiedCodes = Array.from(
            new Set(decoded.candidates.filter((c) => c.crcValid).map((c) => c.masterCode)),
          ).slice(0, 20);
          if (verifiedCodes.length > 0) {
            void triggerBatchLookup(verifiedCodes, runId);
          }
        }, 16);
      });
    },
    [moireSmoothPasses, triggerBatchLookup],
  );

  const loadForensicFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setForensicError('仅支持 PNG / JPG / WebP 等截图或照片文件');
      return;
    }
    setForensicError(null);
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(
        1,
        MAX_FORENSIC_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1),
      );
      const targetWidth = Math.max(1, Math.round(img.naturalWidth * scale));
      const targetHeight = Math.max(1, Math.round(img.naturalHeight * scale));

      const offscreen = document.createElement('canvas');
      offscreen.width = targetWidth;
      offscreen.height = targetHeight;
      const ctx = offscreen.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        setForensicError('当前浏览器不支持 Canvas 像素提取');
        return;
      }
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
      const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
      const rgba: RgbaImage = {
        width: targetWidth,
        height: targetHeight,
        data: new Uint8ClampedArray(imgData.data),
      };

      baseSourceRgbaRef.current = rgba;
      workingRgbaRef.current = rgba;
      setRectifiedActive(false);
      setRegionTool('auto');
      setRoiRect(null);
      setRoiDragStart(null);
      setPerspectivePts([]);
      setForensicFileName(file.name);
      setForensicDimensions({ width: targetWidth, height: targetHeight });
      runAutoDecodeAndLookup(rgba, { moirePasses: moireSmoothPasses });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setForensicError('图片解码失败，请更换有效截图后重试');
    };
    img.src = objectUrl;
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) loadForensicFile(file);
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    if (file) loadForensicFile(file);
  };

  const handleForensicsPaste = (event: ClipboardEvent<HTMLElement>) => {
    const file = Array.from(event.clipboardData?.files ?? []).find((f) =>
      f.type.startsWith('image/'),
    );
    if (file) {
      event.preventDefault();
      loadForensicFile(file);
    }
  };

  const handleOriginalCanvasPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = originalCanvasRef.current;
    if (!canvas || regionTool === 'auto') return;
    const pt = getImageCoordsFromPointer(canvas, event.clientX, event.clientY);

    if (regionTool === 'roi') {
      canvas.setPointerCapture(event.pointerId);
      setRoiDragStart(pt);
      setRoiRect({ x: pt.x, y: pt.y, width: 0, height: 0 });
    } else if (regionTool === 'perspective') {
      setPerspectivePts((prev) => (prev.length >= 4 ? [pt] : [...prev, pt]));
    }
  };

  const handleOriginalCanvasPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = originalCanvasRef.current;
    if (!canvas || regionTool !== 'roi' || !roiDragStart) return;
    const pt = getImageCoordsFromPointer(canvas, event.clientX, event.clientY);
    setRoiRect({
      x: Math.min(roiDragStart.x, pt.x),
      y: Math.min(roiDragStart.y, pt.y),
      width: Math.abs(pt.x - roiDragStart.x),
      height: Math.abs(pt.y - roiDragStart.y),
    });
  };

  const handleOriginalCanvasPointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = originalCanvasRef.current;
    if (regionTool === 'roi' && roiDragStart) {
      if (canvas?.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      setRoiDragStart(null);
    }
  };

  const handleDecodeRoi = () => {
    const current = workingRgbaRef.current;
    if (!current || !roiRect || roiRect.width < 40 || roiRect.height < 40) {
      setForensicError('请先在左侧原图上框选至少 40×40 px 的区域（建议避开大面积黑字或强烈反光）');
      return;
    }
    setForensicError(null);
    const cropped = cropRgba(current, roiRect);
    runAutoDecodeAndLookup(cropped, {
      moirePasses: moireSmoothPasses,
      forceCameraSearch: true,
    });
  };

  const handleApplyPerspectiveAndDecode = () => {
    const base = baseSourceRgbaRef.current;
    if (!base || perspectivePts.length !== 4) {
      setForensicError('请先按顺时针点击屏幕 4 个角：1 左上 → 2 右上 → 3 右下 → 4 左下');
      return;
    }
    setForensicError(null);
    const quad: [Point2D, Point2D, Point2D, Point2D] = [
      perspectivePts[0],
      perspectivePts[1],
      perspectivePts[2],
      perspectivePts[3],
    ];
    const warped = warpPerspectiveRgba(base, quad);
    workingRgbaRef.current = warped;
    setRectifiedActive(true);
    setForensicDimensions({ width: warped.width, height: warped.height });
    setRoiRect(null);
    runAutoDecodeAndLookup(warped, {
      moirePasses: moireSmoothPasses,
      forceCameraSearch: true,
    });
  };

  const handleResetToBaseImage = () => {
    const base = baseSourceRgbaRef.current;
    if (!base) return;
    setForensicError(null);
    workingRgbaRef.current = base;
    setRectifiedActive(false);
    setRegionTool('auto');
    setRoiRect(null);
    setRoiDragStart(null);
    setPerspectivePts([]);
    setForensicDimensions({ width: base.width, height: base.height });
    runAutoDecodeAndLookup(base, { moirePasses: moireSmoothPasses });
  };

  const handleDownloadForensicPng = () => {
    const canvas = forensicCanvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    const stem = (forensicFileName || 'screenshot').replace(/\.[^.]+$/, '');
    link.href = canvas.toDataURL('image/png');
    link.download = `${stem}-blue-forensics.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const statCards: AdminStatCard[] = useMemo(() => {
    if (!overview) return [];
    const { integrity } = overview;
    return [
      {
        id: 'sec-lookup',
        label: '追踪台账总序列',
        value: integrity.latestSeq,
        tone: overview.enabled ? 'success' : 'warning',
        active: activeCardId === 'sec-lookup',
        badge: overview.enabled ? '运行中' : '未开启',
        description: `ΔB=${overview.blueDeltaB} · ${overview.keyRingConfigured ? 'HMAC 密钥已就绪' : '未配置密钥'}`,
      },
      {
        id: 'sec-chain',
        label: '哈希链完整度',
        value: integrity.intact ? '完整' : '异常',
        tone: integrity.intact ? 'success' : 'error',
        active: activeCardId === 'sec-chain',
        badge: `已验 ${integrity.chain.totalChecked} 条`,
        description: `待封存 ${integrity.unanchoredCount} 条`,
      },
      {
        id: 'sec-anchors',
        label: '每日 Merkle 封存',
        value: overview.anchors.length,
        tone: 'info',
        active: activeCardId === 'sec-anchors',
        badge: overview.anchorMode,
        description: `已检验 ${integrity.anchorsChecked} 个日锚点`,
      },
      {
        id: 'sec-tamper',
        label: '水印篡改告警',
        value: overview.tamperEvents.length,
        tone: overview.tamperEvents.length > 0 ? 'warning' : 'default',
        active: activeCardId === 'sec-tamper',
        badge: '安全事件',
        description: 'DOM 隐形水印篡改探测记录',
      },
    ];
  }, [overview, activeCardId]);

  const handleSelectStatCard = (id: string | null) => {
    setActiveCardId(id);
    if (!id) return;
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="价格防泄漏溯源工作台"
        description="基于类 SKU 编码（Crockford Base32 + CRC-5）、蓝通道隐形水印与不可篡改 HMAC-SHA256 / Merkle 区块链台账反查截图来源。"
        secondaryActions={
          <button
            type="button"
            onClick={() => void fetchOverview()}
            disabled={loadingOverview}
            className={`${uiSurfaces.buttonGhost} ${workbenchControl}`}
          >
            <RefreshCw className={`h-4 w-4 ${loadingOverview ? 'motion-safe:animate-spin' : ''}`} />
            刷新概览
          </button>
        }
      />

      {overviewError && (
        <div role="alert" className={`rounded-brand border p-4 text-sm ${ALERT_TONE_CLASSES.error}`}>
          {overviewError}
        </div>
      )}

      {overview && !overview.keyRingConfigured && (
        <div role="alert" className={`rounded-brand border p-4 text-sm ${ALERT_TONE_CLASSES.warning}`}>
          当前环境变量尚未配置有效签名密钥（<code className="font-mono">PRICE_TRACE_HMAC_KEY_V1</code>），台账签发、链校验与区块封存均处于安全阻断状态。
        </div>
      )}

      {statCards.length > 0 && (
        <AdminStatCards cards={statCards} onSelect={handleSelectStatCard} label="溯源台账关键指标" />
      )}

      {/* Section 1: 8-char Lookup */}
      <section
        id="sec-lookup"
        aria-labelledby="lookup-heading"
        className={`rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.panel}`}
      >
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="lookup-heading" className={`flex items-center gap-2 text-lg font-medium ${uiSurfaces.titleText}`}>
              <Fingerprint className="h-5 w-5" />
              8 位追溯码 / 主批次码反查
            </h2>
            <p className={`mt-1 text-xs leading-5 ${uiSurfaces.textSecondary}`}>
              输入截图中的 8 位类 SKU 追溯码（或 6 位主批次码），系统自动规范化易混淆字符（O→0、I/L→1）并通过 CRC-5 校错或邻位模糊召回对应账号。
            </p>
          </div>
        </div>

        <form onSubmit={handleLookupSubmit} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className={`pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 ${uiSurfaces.textQuaternary}`}
            />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="例如：9K2M4T8P（或输入模糊占位如 9K?M4T8P）"
              aria-label="8 位追溯编码或 6 位主批次码"
              className={`min-h-11 w-full rounded-brand pl-10 pr-4 font-mono text-sm uppercase tracking-wider ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} shrink-0 px-5`}
          >
            <Search className="h-4 w-4" />
            {searching ? '反查中...' : '立即反查'}
          </button>
        </form>

        {lookupError && (
          <p role="alert" className={`mt-3 text-sm ${'text-[var(--brand-color-error-text)]'}`}>
            {lookupError}
          </p>
        )}

        {lookupResult && (
          <div className="mt-5 space-y-4">
            <div className={`flex flex-wrap items-center gap-2 rounded-brand border px-3.5 py-2.5 text-xs ${uiSurfaces.border} ${'bg-[var(--brand-color-bg-subtle)]'}`}>
              <span className={uiSurfaces.semantic.badge[LOOKUP_MODE_LABELS[lookupResult.mode].tone]}>
                {LOOKUP_MODE_LABELS[lookupResult.mode].label}
              </span>
              <span className={uiSurfaces.textSecondary}>
                规范化查询：<code className="font-mono font-medium">{lookupResult.normalizedQuery || '-'}</code>
              </span>
              {lookupResult.validCrc !== null && (
                <span className={lookupResult.validCrc ? 'text-[var(--brand-color-success-text)]' : 'text-[var(--brand-color-warning-text)]'}>
                  CRC-5：{lookupResult.validCrc ? '校验通过' : '校验未通过（已尝试 1 位容错）'}
                </span>
              )}
              <span className={`ml-auto tabular-nums ${uiSurfaces.textSecondary}`}>
                共命中 {lookupResult.matches.length} 条记录
              </span>
            </div>

            {lookupResult.matches.length === 0 ? (
              <div className={`rounded-brand-lg border border-dashed p-6 text-center text-sm ${uiSurfaces.border} ${uiSurfaces.textSecondary}`}>
                未在当前追踪台账中匹配到对应记录；请核对字符或先在下方「离线 2D 水印自动解码器」载入原图自动解码。
              </div>
            ) : (
              <div className="space-y-4">
                {lookupResult.matches.map((match) => (
                  <TraceMatchCard
                    key={match.entry.id}
                    match={match}
                    keyPrefix="lookup"
                    copiedId={copiedId}
                    onCopyJson={handleCopyJson}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 2: Client-only Offline 2D Blind Watermark Auto-Decoder & Forensics */}
      <section
        id="sec-forensics"
        aria-labelledby="forensics-heading"
        onPaste={handleForensicsPaste}
        className={`rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.panel}`}
      >
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="forensics-heading" className={`flex items-center gap-2 text-lg font-medium ${uiSurfaces.titleText}`}>
              <Lock className="h-5 w-5" />
              本地离线 2D 防伪网格自动解码与取证工具
            </h2>
            <p className={`mt-1 text-xs leading-5 ${uiSurfaces.textSecondary}`}>
              图片仅在浏览器本地执行自适应高通滤波、2D FFT 角度/缩放配准与 Reed-Muller 纠错解码，原始像素绝不上传服务器；解码出 CRC-10 有效批次码后自动关联区块链台账并定位泄密账号。
            </p>
          </div>
        </div>

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDraggingFile(true);
          }}
          onDragLeave={() => setDraggingFile(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center gap-3 rounded-brand-lg border-2 border-dashed p-6 text-center transition-colors ${
            draggingFile
              ? 'border-[var(--brand-color-primary)] bg-[var(--surface-active)]'
              : `${uiSurfaces.border} bg-[var(--brand-color-bg-subtle)]`
          }`}
        >
          <Upload className={`h-6 w-6 ${uiSurfaces.textSecondary}`} />
          <div className="space-y-1">
            <p className={`text-sm font-medium ${uiSurfaces.titleText}`}>
              {forensicFileName
                ? `已载入：${forensicFileName}（当前处理尺寸 ${forensicDimensions?.width ?? 0} × ${forensicDimensions?.height ?? 0} px）`
                : '拖入、选择或 Ctrl/⌘+V 粘贴疑似泄露的价格截图或手机翻拍照片'}
            </p>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>
              支持 PNG / JPG / WebP；支持整图自动识别、局部浅色区域框选解码与手机倾斜拍照 4 角透视拉正。
            </p>
          </div>
          <label
            className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} cursor-pointer px-4`}
          >
            选择截图或屏摄照片
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="sr-only"
            />
          </label>
        </div>

        {forensicError && (
          <p role="alert" className="mt-3 text-sm text-[var(--brand-color-error-text)]">
            {forensicError}
          </p>
        )}

        {forensicDimensions && (
          <div className="mt-5 space-y-4">
            {/* Auto-decoder status, telemetry, candidate pills & inline ledger evidence */}
            <div className={`rounded-brand-lg border p-4 ${uiSurfaces.border} bg-[var(--brand-color-bg-subtle)]`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <ScanSearch className="h-4 w-4 text-[var(--brand-color-primary)]" />
                  <span className={`text-sm font-medium ${uiSurfaces.titleText}`}>
                    离线 2D 水印自动解码与链上反查
                  </span>
                  {decodingWatermark ? (
                    <span className={uiSurfaces.semantic.badge.info}>正在分析像素与 FFT 频谱...</span>
                  ) : decodeResult?.matched ? (
                    <span className={uiSurfaces.semantic.badge.success}>CRC-10 校验通过 · 已定位有效主码</span>
                  ) : decodeResult && decodeResult.candidates.length > 0 ? (
                    <span className={uiSurfaces.semantic.badge.warning}>
                      发现弱候选信号（建议框选无黑字浅色背景或透视拉正）
                    </span>
                  ) : decodeResult ? (
                    <span className={uiSurfaces.semantic.badge.error}>
                      未检出完整 10×10 防伪网格
                    </span>
                  ) : null}
                </div>

                <button
                  type="button"
                  disabled={decodingWatermark}
                  onClick={() =>
                    workingRgbaRef.current &&
                    runAutoDecodeAndLookup(workingRgbaRef.current, {
                      moirePasses: moireSmoothPasses,
                      forceCameraSearch: true,
                    })
                  }
                  className={`${uiSurfaces.buttonSecondary} ${workbenchControl} px-3.5 text-xs`}
                >
                  <ScanSearch className="h-3.5 w-3.5" />
                  深度旋转/缩放重搜
                </button>
              </div>

              {decodeResult && (
                <div className={`mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                  <span>
                    最佳通道：{decodeResult.telemetry.bestChannel ? CHANNEL_DISPLAY_LABELS[decodeResult.telemetry.bestChannel] : '-'}
                  </span>
                  <span>导频 SNR：{decodeResult.telemetry.bestPilotSnr.toFixed(2)}</span>
                  <span>
                    估计格距：{decodeResult.telemetry.detectedPitchPx !== null ? `${decodeResult.telemetry.detectedPitchPx.toFixed(2)} px` : '-'}
                  </span>
                  <span>
                    旋转角：{decodeResult.telemetry.detectedAngleDeg !== null ? `${decodeResult.telemetry.detectedAngleDeg.toFixed(2)}°` : '-'}
                  </span>
                  <span>模式：{decodeResult.telemetry.usedFastPath ? '截图快速通道' : 'FFT 相机配准'}</span>
                  <span>耗时：{decodeResult.telemetry.elapsedMs} ms</span>
                </div>
              )}

              {decodeResult && decodeResult.candidates.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className={`text-xs ${uiSurfaces.textSecondary}`}>解码候选：</span>
                  {decodeResult.candidates.map((cand) => (
                    <button
                      key={`${cand.masterCode}-${cand.channel ?? 'any'}`}
                      type="button"
                      onClick={() => {
                        setQuery(cand.masterCode);
                        void runLookup(cand.masterCode);
                      }}
                      className={`${uiSurfaces.buttonSecondary} ${workbenchControl} gap-2 px-3 font-mono text-xs tabular-nums`}
                    >
                      <span className={`font-medium ${uiSurfaces.titleText}`}>{cand.masterCode}</span>
                      <span className={cand.crcValid ? 'text-[var(--brand-color-success-text)]' : 'text-[var(--brand-color-warning-text)]'}>
                        {cand.crcValid ? 'CRC通过' : '未过CRC'}
                      </span>
                      <span className={uiSurfaces.textQuaternary}>
                        SNR {cand.pilotSnr.toFixed(1)} · 置信 {cand.confidence}%
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {autoLookupLoading && (
                <p className={`mt-3 text-xs ${uiSurfaces.textInteractive}`}>
                  正在自动查询区块链价格溯源台账并验证 Merkle 存证...
                </p>
              )}

              {autoLookupError && (
                <p role="alert" className="mt-3 text-xs text-[var(--brand-color-error-text)]">
                  {autoLookupError}
                </p>
              )}

              {autoLookupResult && (
                <div className="mt-4 space-y-3 border-t border-[var(--brand-color-border-secondary)] pt-4">
                  {autoLookupResult.matches.length > 0 ? (
                    <>
                      <p className={`text-xs font-medium text-[var(--brand-color-success-text)]`}>
                        自动溯源命中 {autoLookupResult.matches.length} 条区块链台账记录（同步已填入上方查询框）：
                      </p>
                      <div className="space-y-4">
                        {autoLookupResult.matches.map((match) => (
                          <TraceMatchCard
                            key={match.entry.id}
                            match={match}
                            keyPrefix="auto"
                            copiedId={copiedId}
                            onCopyJson={handleCopyJson}
                          />
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className={`text-xs ${uiSurfaces.textSecondary}`}>
                      本地已成功解码主批次码{' '}
                      <code className="font-mono font-medium">{autoLookupResult.queriedCodes.join(', ')}</code>
                      ，但在当前环境台账中暂未查到对应区块记录（可能是图片源自其他环境，或合成测试用例码尚未写入当前数据库）。
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Region / 4-corner Perspective Rectification Toolbar */}
            <div className={`flex flex-wrap items-center justify-between gap-3 rounded-brand border bg-[var(--brand-color-bg-subtle)] p-3.5 ${uiSurfaces.border}`}>
              <div role="group" aria-label="解码区域与透视校正模式" className="flex flex-wrap items-center gap-2">
                {([
                  { id: 'auto', label: '整图自动' },
                  { id: 'roi', label: '框选干净区域 (ROI)' },
                  { id: 'perspective', label: '4 角透视拉正' },
                ] as const).map((tool) => {
                  const active = regionTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setRegionTool(tool.id);
                        if (tool.id !== 'auto') {
                          setForensicView('split');
                        }
                      }}
                      className={`${uiSurfaces.buttonSecondary} ${workbenchControl} px-3 text-xs ${
                        active ? workbenchSelected : ''
                      }`}
                    >
                      {tool.id === 'roi' ? <Crop className="h-3.5 w-3.5" /> : null}
                      {tool.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {regionTool === 'roi' && (
                  <>
                    <span className={`text-xs ${uiSurfaces.textSecondary}`}>
                      {roiRect && roiRect.width >= 40 && roiRect.height >= 40
                        ? `已选 ${Math.round(roiRect.width)} × ${Math.round(roiRect.height)} px`
                        : '请在左侧原图上拖拽框选无重影浅色区域'}
                    </span>
                    <button
                      type="button"
                      disabled={!roiRect || roiRect.width < 40 || roiRect.height < 40 || decodingWatermark}
                      onClick={handleDecodeRoi}
                      className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} px-3.5 text-xs`}
                    >
                      解码所选区域
                    </button>
                  </>
                )}

                {regionTool === 'perspective' && (
                  <>
                    <span className={`text-xs ${uiSurfaces.textSecondary}`}>
                      按顺时针点击屏幕四角（{PERSPECTIVE_CORNER_LABELS[perspectivePts.length] ?? '已完成 4/4'}，已选{' '}
                      <span className="font-mono tabular-nums">{perspectivePts.length}/4</span>）
                    </span>
                    <button
                      type="button"
                      disabled={perspectivePts.length !== 4 || decodingWatermark}
                      onClick={handleApplyPerspectiveAndDecode}
                      className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} px-3.5 text-xs`}
                    >
                      透视拉正并自动解码
                    </button>
                  </>
                )}

                {(rectifiedActive || roiRect || perspectivePts.length > 0) && (
                  <button
                    type="button"
                    onClick={handleResetToBaseImage}
                    className={`${uiSurfaces.buttonGhost} ${workbenchControl} px-3 text-xs`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    还原原图与选区
                  </button>
                )}
              </div>
            </div>

            {/* Visual High-Pass Filters Toolbar */}
            <div className={`flex flex-wrap items-center justify-between gap-3 rounded-brand border bg-[var(--brand-color-bg-subtle)] p-3.5 ${uiSurfaces.border}`}>
              <div role="group" aria-label="局部高通可视通道" className="flex flex-wrap gap-2">
                {([
                  { id: 'local-chroma', label: '局部高通 · 蓝黄差 (相机默认)' },
                  { id: 'local-rg', label: '局部高通 · 绿红差 (日间防过曝)' },
                  { id: 'local-luma', label: '局部高通 · 亮度 Y' },
                  { id: 'local-blue', label: '局部高通 · 仅蓝通道' },
                  { id: 'global-auto', label: '经典全局蓝差' },
                ] as const).map((item) => {
                  const active = visualMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setVisualMode(item.id)}
                      className={`${uiSurfaces.buttonSecondary} ${workbenchControl} px-3 text-xs ${
                        active ? workbenchSelected : ''
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div role="group" aria-label="摩尔纹平滑强度" className="flex items-center gap-1.5">
                  <span className={`text-xs ${uiSurfaces.textSecondary}`}>去摩尔纹</span>
                  {([
                    { passes: 0, label: '关' },
                    { passes: 1, label: '标准' },
                    { passes: 2, label: '强力' },
                  ] as const).map((opt) => {
                    const active = moireSmoothPasses === opt.passes;
                    return (
                      <button
                        key={opt.passes}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setMoireSmoothPasses(opt.passes);
                          if (workingRgbaRef.current) {
                            runAutoDecodeAndLookup(workingRgbaRef.current, { moirePasses: opt.passes });
                          }
                        }}
                        className={`${uiSurfaces.buttonSecondary} ${workbenchControl} px-2.5 text-xs ${
                          active ? workbenchSelected : ''
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <label className={`flex min-h-11 items-center gap-2 text-xs ${uiSurfaces.titleText}`}>
                  <span>增强倍率</span>
                  <input
                    type="range"
                    min={8}
                    max={56}
                    step={2}
                    value={forensicGain}
                    onChange={(event) => setForensicGain(Number(event.target.value))}
                    className="h-2 w-28 accent-[var(--brand-color-primary)]"
                  />
                  <span className="w-8 text-right font-mono tabular-nums">{forensicGain}×</span>
                </label>

                <button
                  type="button"
                  aria-pressed={forensicInvert}
                  onClick={() => setForensicInvert((prev) => !prev)}
                  className={`${uiSurfaces.buttonSecondary} ${workbenchControl} px-3 text-xs ${
                    forensicInvert ? workbenchSelected : ''
                  }`}
                >
                  {forensicInvert ? '白底黑纹（已开启）' : '黑底白纹'}
                </button>

                <button
                  type="button"
                  onClick={() => setForensicView((prev) => (prev === 'split' ? 'extracted' : 'split'))}
                  className={`${uiSurfaces.buttonGhost} ${workbenchControl} px-3 text-xs`}
                >
                  {forensicView === 'split' ? '全幅查看增强图' : '双栏对照'}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadForensicPng}
                  className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} px-3.5 text-xs`}
                >
                  <Download className="h-3.5 w-3.5" />
                  下载增强图 (.png)
                </button>
              </div>
            </div>

            <div className={`grid gap-4 ${forensicView === 'split' ? 'lg:grid-cols-2' : 'grid-cols-1'}`}>
              {forensicView === 'split' && (
                <div className={`overflow-hidden rounded-brand border bg-[var(--brand-color-bg-subtle)] p-3 ${uiSurfaces.border}`}>
                  <p className={`mb-2 text-xs font-medium ${uiSurfaces.textSecondary}`}>
                    {rectifiedActive ? '透视拉正后工作图像' : '原始上传图像'}
                    {regionTool === 'roi' ? '（拖拽框选局部区域）' : regionTool === 'perspective' ? '（依次点选 4 角）' : ''}
                  </p>
                  <div className="max-h-[520px] overflow-auto rounded-lg border border-[var(--brand-color-border-secondary)] bg-white dark:bg-slate-950">
                    <canvas
                      ref={originalCanvasRef}
                      onPointerDown={handleOriginalCanvasPointerDown}
                      onPointerMove={handleOriginalCanvasPointerMove}
                      onPointerUp={handleOriginalCanvasPointerUp}
                      onPointerCancel={handleOriginalCanvasPointerUp}
                      className={`block h-auto max-w-full ${
                        regionTool === 'auto'
                          ? ''
                          : regionTool === 'roi'
                            ? 'cursor-crosshair touch-none'
                            : 'cursor-copy touch-none'
                      }`}
                    />
                  </div>
                </div>
              )}

              <div className={`overflow-hidden rounded-brand border bg-[var(--brand-color-bg-subtle)] p-3 ${uiSurfaces.border}`}>
                <p className={`mb-2 text-xs font-medium ${uiSurfaces.titleText}`}>
                  高通取证增强图（增益 {forensicGain}× · {visualMode}）
                </p>
                <div className="max-h-[520px] overflow-auto rounded-lg border border-[var(--brand-color-border-secondary)] bg-white dark:bg-slate-950">
                  <canvas ref={forensicCanvasRef} className="block h-auto max-w-full" />
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Section 3: Chain Verify + Merkle Anchors */}
      <section
        id="sec-chain"
        aria-labelledby="chain-heading"
        className={`rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.panel}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="chain-heading" className={`flex items-center gap-2 text-lg font-medium ${uiSurfaces.titleText}`}>
              <ShieldCheck className="h-5 w-5" />
              区块哈希链校验 &amp; 每日 Merkle 锚定
            </h2>
            <p className={`mt-1 text-xs leading-5 ${uiSurfaces.textSecondary}`}>
              检验全库追踪记录的前后 HMAC-SHA256 哈希连接、序号连续性与日级 Merkle Root 封存完整性；支持按 Asia/Shanghai（UTC+8）手工补封当日区块。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleVerifyChain()}
              disabled={verifyingChain}
              className={`${uiSurfaces.buttonSecondary} ${workbenchControl} px-4 text-sm`}
            >
              <RefreshCw className={`h-4 w-4 ${verifyingChain ? 'motion-safe:animate-spin' : ''}`} />
              {verifyingChain ? '校验中...' : '立即校验全链'}
            </button>
            <button
              type="button"
              onClick={() => void handleSealNow()}
              disabled={sealing}
              className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} px-4 text-sm`}
            >
              <CheckCircle2 className="h-4 w-4" />
              {sealing ? '封存中...' : '立即封存区块'}
            </button>
          </div>
        </div>

        {verifyError && (
          <div role="alert" className={`mt-4 rounded-brand border p-3.5 text-sm ${ALERT_TONE_CLASSES.error}`}>
            {verifyError}
          </div>
        )}

        {sealFeedback && (
          <div
            role="status"
            className={`mt-4 rounded-brand border p-3.5 text-sm ${ALERT_TONE_CLASSES[sealFeedback.tone]}`}
          >
            {sealFeedback.text}
          </div>
        )}

        {verifyReport && (
          <div
            className={`mt-4 rounded-brand border p-4 text-sm ${
              verifyReport.intact ? ALERT_TONE_CLASSES.success : ALERT_TONE_CLASSES.error
            }`}
          >
            <p className="font-medium">
              {verifyReport.intact
                ? `全链校验通过：共核验 ${verifyReport.chain.totalChecked} 条追踪记录、${verifyReport.anchorsChecked} 个日锚点，未发现任何篡改或断链。`
                : `发现异常：首处断链序号 #${verifyReport.chain.firstBrokenSeq ?? '-'}，异常块 ${verifyReport.chain.brokenEntries.length} 条，异常锚点 ${verifyReport.brokenAnchors.length} 个。`}
            </p>
            {(verifyReport.chain.brokenEntries.length > 0 || verifyReport.brokenAnchors.length > 0) && (
              <ul className="mt-2 list-disc space-y-1 pl-5 font-mono text-xs">
                {verifyReport.chain.brokenEntries.slice(0, 10).map((broken) => (
                  <li key={broken.seq}>
                    seq #{broken.seq}: {broken.reason}
                  </li>
                ))}
                {verifyReport.brokenAnchors.map((anchor) => (
                  <li key={anchor.anchorDate}>
                    anchor {anchor.anchorDate}: {anchor.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div id="sec-anchors" className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className={`border-b ${uiSurfaces.border} text-xs ${uiSurfaces.textSecondary}`}>
                <th className="py-2.5 pr-4 font-medium">锚定日期 (UTC+8)</th>
                <th className="py-2.5 pr-4 font-medium">区块序号范围</th>
                <th className="py-2.5 pr-4 font-medium">条数</th>
                <th className="py-2.5 pr-4 font-medium">Merkle Root</th>
                <th className="py-2.5 pr-4 font-medium">锚定模式</th>
                <th className="py-2.5 font-medium">封存时间</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--brand-color-border-secondary)] tabular-nums">
              {overview && overview.anchors.length > 0 ? (
                overview.anchors.map((anchor) => (
                  <tr key={anchor.id}>
                    <td className={`py-3 pr-4 font-mono font-medium ${uiSurfaces.titleText}`}>{anchor.anchorDate}</td>
                    <td className="py-3 pr-4 font-mono text-xs">
                      #{anchor.fromSeq} – #{anchor.toSeq}
                    </td>
                    <td className="py-3 pr-4 font-mono">{anchor.entryCount}</td>
                    <td className="py-3 pr-4 font-mono text-xs" title={anchor.merkleRoot}>
                      {shortHash(anchor.merkleRoot)}
                    </td>
                    <td className="py-3 pr-4">
                      <span className={uiSurfaces.semantic.badge.info}>{anchor.externalProofType}</span>
                    </td>
                    <td className={`py-3 text-xs ${uiSurfaces.textSecondary}`}>{formatDateTime(anchor.createdAt)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className={`py-6 text-center text-sm ${uiSurfaces.textSecondary}`}>
                    暂无已封存的每日 Merkle 锚点
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 4: Tamper Events */}
      <section
        id="sec-tamper"
        aria-labelledby="tamper-heading"
        className={`rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.panel}`}
      >
        <div className="mb-4">
          <h2 id="tamper-heading" className={`flex items-center gap-2 text-lg font-medium ${uiSurfaces.titleText}`}>
            {overview && overview.tamperEvents.length > 0 ? (
              <ShieldAlert className="h-5 w-5 text-[var(--brand-color-warning-text)]" />
            ) : (
              <AlertTriangle className="h-5 w-5" />
            )}
            蓝通道隐形水印篡改探测日志（PRICE_WATERMARK_TAMPERED）
          </h2>
          <p className={`mt-1 text-xs leading-5 ${uiSurfaces.textSecondary}`}>
            当浏览器插件或控制台恶意隐藏、移除、重排核心价格区域的水印层时，前端自愈监听器将静默上报安全审计记录。
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className={`border-b ${uiSurfaces.border} text-xs ${uiSurfaces.textSecondary}`}>
                <th className="py-2.5 pr-4 font-medium">时间</th>
                <th className="py-2.5 pr-4 font-medium">触发用户</th>
                <th className="py-2.5 pr-4 font-medium">来源 IP</th>
                <th className="py-2.5 pr-4 font-medium">页面路径</th>
                <th className="py-2.5 pr-4 font-medium">触发原因</th>
                <th className="py-2.5 font-medium">关联主批次码</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--brand-color-border-secondary)] tabular-nums">
              {overview && overview.tamperEvents.length > 0 ? (
                overview.tamperEvents.map((event) => {
                  const meta = parseTamperMetadata(event.metadata);
                  return (
                    <tr key={event.id}>
                      <td className={`py-3 pr-4 text-xs ${uiSurfaces.textSecondary}`}>{formatDateTime(event.createdAt)}</td>
                      <td className="py-3 pr-4 text-xs">
                        {event.user ? (
                          <span className={uiSurfaces.titleText}>
                            {event.user.name || event.user.email}
                            <span className={`ml-1 font-mono ${uiSurfaces.textSecondary}`}>({event.user.email})</span>
                          </span>
                        ) : (
                          <span className="font-mono">{event.userId || '-'}</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs">{event.ip || '-'}</td>
                      <td className="py-3 pr-4 font-mono text-xs">{meta.routePath}</td>
                      <td className="py-3 pr-4">
                        <span className={uiSurfaces.semantic.badge.warning}>{meta.tamperReason}</span>
                      </td>
                      <td className="py-3">
                        {meta.masterCode ? (
                          <button
                            type="button"
                            onClick={() => {
                              setQuery(meta.masterCode);
                              void runLookup(meta.masterCode);
                              document.getElementById('sec-lookup')?.scrollIntoView({ behavior: 'smooth' });
                            }}
                            className={`inline-flex min-h-11 items-center font-mono text-xs underline ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                          >
                            {meta.masterCode}
                          </button>
                        ) : (
                          <span className={`text-xs ${uiSurfaces.textQuaternary}`}>-</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className={`py-6 text-center text-sm ${uiSurfaces.textSecondary}`}>
                    近期未捕获到水印节点篡改行为
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
