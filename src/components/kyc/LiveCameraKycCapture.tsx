'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  SwitchCamera,
} from 'lucide-react';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { KYC_DOC_TYPES, type KycDocType } from '@/lib/kyc';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type KycTriggerContext = 'register_complete' | 'checkout_credit' | 'account_settings';

type LiveCameraKycCaptureProps = {
  mode?: 'direct' | 'mobile_handoff';
  handoffToken?: string;
  triggerContext: KycTriggerContext;
  initialDocType?: KycDocType | null;
  previewMode?: boolean;
  onSubmitted: (result: { kycStatus: 'pending'; docType: KycDocType }) => void;
  onCancel?: () => void;
};

type CaptureTab = 'camera' | 'qr';

function isProbablyMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(navigator.userAgent);
}

export default function LiveCameraKycCapture({
  mode = 'direct',
  handoffToken,
  triggerContext,
  initialDocType,
  previewMode = false,
  onSubmitted,
  onCancel,
}: LiveCameraKycCaptureProps) {
  const [docType, setDocType] = useState<KycDocType>(initialDocType ?? 'student_id');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [captureTab, setCaptureTab] = useState<CaptureTab>(() => {
    if (mode === 'mobile_handoff') return 'camera';
    return isProbablyMobileBrowser() ? 'camera' : 'qr';
  });

  // Live camera state — strictly getUserMedia, zero file-input / gallery fallback.
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [previewSimulated, setPreviewSimulated] = useState(false);

  // PC → Mobile QR handoff state
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState('');
  const [qrSession, setQrSession] = useState<{
    sessionId: string;
    mobilePath: string;
    qrDataUrl: string;
    expiresAt: string;
  } | null>(null);
  const [qrStatus, setQrStatus] = useState<'idle' | 'waiting' | 'uploaded' | 'expired'>('idle');

  const stopCamera = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    return () => {
      if (capturedUrl) {
        URL.revokeObjectURL(capturedUrl);
      }
    };
  }, [capturedUrl]);

  const startCamera = useCallback(async (preferredFacing: 'environment' | 'user' = facingMode) => {
    setCameraError('');
    setSubmitError('');
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraError('当前浏览器或环境不支持直接调用摄像头（需 HTTPS 环境）。请切换至「手机扫码实拍」。');
      return;
    }
    setCameraLoading(true);
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: preferredFacing },
          width: { ideal: 1600 },
          height: { ideal: 1200 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError('未获得摄像头权限，请在浏览器设置中允许访问摄像头，或切换至「手机扫码实拍」。');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError('未检测到可用摄像头（常见于实验室台式机），请切换至「手机扫码实拍」。');
      } else {
        setCameraError('无法打开摄像头，请重试或切换至「手机扫码实拍」。');
      }
      setCameraActive(false);
    } finally {
      setCameraLoading(false);
    }
  }, [facingMode, stopCamera]);

  const switchCamera = async () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    if (cameraActive) {
      await startCamera(nextFacing);
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('相机画面尚未就绪，请稍候再试');
      return;
    }
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCameraError('无法截取相机画面，请重试');
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError('拍照生成失败，请重试');
          return;
        }
        if (capturedUrl) URL.revokeObjectURL(capturedUrl);
        setCapturedBlob(blob);
        setCapturedUrl(URL.createObjectURL(blob));
        setPreviewSimulated(false);
        stopCamera();
      },
      'image/jpeg',
      0.88,
    );
  };

  const retakePhoto = () => {
    if (capturedUrl) URL.revokeObjectURL(capturedUrl);
    setCapturedBlob(null);
    setCapturedUrl(null);
    setPreviewSimulated(false);
    setSubmitError('');
    void startCamera(facingMode);
  };

  const simulatePreviewCapture = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 400;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ecfdf5';
    ctx.fillRect(0, 0, 640, 400);
    ctx.strokeStyle = '#047857';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, 600, 360);
    ctx.fillStyle = '#065f46';
    ctx.font = '28px sans-serif';
    ctx.fillText('LIBEREAL 实拍证件预览示例', 120, 175);
    ctx.font = '18px sans-serif';
    ctx.fillText('（仅用于本地交互验收，不会上传服务器）', 135, 225);
    canvas.toBlob((blob) => {
      if (!blob) return;
      if (capturedUrl) URL.revokeObjectURL(capturedUrl);
      setCapturedBlob(blob);
      setCapturedUrl(URL.createObjectURL(blob));
      setPreviewSimulated(true);
      stopCamera();
    }, 'image/jpeg', 0.85);
  };

  const createQrSession = useCallback(async () => {
    setQrError('');
    if (previewMode) {
      setQrSession({
        sessionId: 'preview-session',
        mobilePath: '/kyc/capture?token=preview',
        qrDataUrl: '',
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      });
      setQrStatus('waiting');
      return;
    }
    setQrLoading(true);
    try {
      const res = await fetch('/api/kyc/capture-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docType, triggerContext }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQrError(data.error || '生成扫码链接失败，请稍后重试');
        return;
      }
      setQrSession(data);
      setQrStatus('waiting');
    } catch {
      setQrError('网络异常，无法生成二维码');
    } finally {
      setQrLoading(false);
    }
  }, [docType, previewMode, triggerContext]);

  useEffect(() => {
    if (previewMode || !qrSession || qrStatus !== 'waiting') return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/kyc/capture-session/${encodeURIComponent(qrSession.sessionId)}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.status === 'uploaded') {
          setQrStatus('uploaded');
          window.clearInterval(timer);
          onSubmitted({ kycStatus: 'pending', docType });
        } else if (data.status === 'expired') {
          setQrStatus('expired');
          window.clearInterval(timer);
        }
      } catch {
        // Keep polling quietly on transient network hiccups.
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [docType, onSubmitted, previewMode, qrSession, qrStatus]);

  const handleSubmit = async () => {
    setSubmitError('');
    if (!consentAccepted) {
      setSubmitError('请先单独勾选并同意证件实拍核验授权');
      return;
    }
    if (!capturedBlob) {
      setSubmitError('请先完成现场实拍');
      return;
    }
    if (previewMode) {
      onSubmitted({ kycStatus: 'pending', docType });
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('docType', docType);
      formData.append('consentAccepted', 'true');
      formData.append('photo', capturedBlob, `kyc-${Date.now()}.jpg`);

      const endpoint = mode === 'mobile_handoff'
        ? '/api/kyc/capture-session/upload'
        : '/api/kyc/submit';

      if (mode === 'mobile_handoff') {
        formData.append('token', handoffToken ?? '');
      } else {
        formData.append('triggerContext', triggerContext);
      }

      const res = await fetch(endpoint, { method: 'POST', body: formData });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setSubmitError(data?.error || '提交失败，请重试');
        return;
      }
      onSubmitted({ kycStatus: 'pending', docType });
    } catch {
      setSubmitError('网络错误，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. 证件类型 */}
      <div>
        <span className={`block text-[length:var(--type-body)] font-medium mb-2 ${uiSurfaces.titleText}`}>
          选择证件类型 <span className="text-[var(--brand-color-error-text)]">*</span>
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="group" aria-label="证件类型选择">
          {KYC_DOC_TYPES.map((item) => {
            const active = docType === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                onClick={() => setDocType(item.value)}
                className={`min-h-[44px] rounded-xl px-3.5 text-left text-[length:var(--type-button)] transition-colors ${uiSurfaces.focusRing} ${
                  active ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. 拍摄要求提示 */}
      <div className="rounded-xl border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--brand-color-text)]">
        <ul className="list-disc pl-4 space-y-0.5 text-[var(--brand-color-text-secondary)]">
          <li>请拍摄完整证件正面原件（无需遮挡人像），确保姓名、单位与照片清晰反光不严重。</li>
          <li>请勿拍摄居民身份证或护照。</li>
        </ul>
      </div>

      {/* 3. 单独同意（个保法第 29 条） */}
      <label
        htmlFor="kyc-separate-consent"
        className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-3.5 text-xs leading-relaxed text-[var(--brand-color-text-secondary)]"
      >
        <input
          id="kyc-separate-consent"
          type="checkbox"
          checked={consentAccepted}
          onChange={(e) => {
            const checked = e.target.checked;
            setConsentAccepted(checked);
            if (!checked) {
              stopCamera();
            } else if (mode === 'direct' && captureTab === 'qr' && !qrSession && !qrLoading) {
              void createQrSession();
            }
          }}
          className={`mt-0.5 h-5 w-5 min-h-[20px] min-w-[20px] shrink-0 rounded-[var(--brand-border-radius-sm)] border-[var(--surface-border)] accent-[var(--brand-color-primary)] ${uiSurfaces.focusRing}`}
        />
        <span>
          <span className={`font-medium ${uiSurfaces.titleText}`}>本人同意：</span>
          本人同意拍摄并提交上述科研/工作证件完整照片（含证面头像）为本人证件，仅用于 LIBEREAL 科研采购主体人工身份核验；系统将自动添加防盗水印并加密隔离存储，审核完成后 7 日内自动物理删除原图。（盗用他人证件需承担相关法律责任。）
        </span>
      </label>

      {!consentAccepted && (
        <p className={`text-xs ${uiSurfaces.mutedText}`}>
          勾选上述同意项后，即可启用现场实拍或手机扫码实拍。
        </p>
      )}

      {/* 4. 拍摄区 */}
      {consentAccepted && (
        <div className="space-y-3">
          {mode === 'direct' && (
            <div className="flex gap-2" role="tablist" aria-label="拍摄方式">
              <button
                type="button"
                role="tab"
                aria-selected={captureTab === 'camera'}
                onClick={() => setCaptureTab('camera')}
                className={`min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-[length:var(--type-button)] ${
                  captureTab === 'camera' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
                }`}
              >
                <Camera className="h-4 w-4" />
                本机相机实拍
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={captureTab === 'qr'}
                onClick={() => {
                  stopCamera();
                  setCaptureTab('qr');
                  if (!qrSession && !qrLoading) {
                    void createQrSession();
                  }
                }}
                className={`min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-[length:var(--type-button)] ${
                  captureTab === 'qr' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
                }`}
              >
                <QrCode className="h-4 w-4" />
                手机扫码实拍
              </button>
            </div>
          )}

          {captureTab === 'camera' && (
            <div className="space-y-3">
              {cameraError && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3.5 py-2.5 text-xs text-[var(--brand-color-error-text)]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p>{cameraError}</p>
                    {mode === 'direct' && (
                      <button
                        type="button"
                        onClick={() => setCaptureTab('qr')}
                        className="mt-1.5 font-medium underline"
                      >
                        改为手机扫码实拍
                      </button>
                    )}
                  </div>
                </div>
              )}

              {capturedUrl ? (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] aspect-[4/3]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={capturedUrl}
                      alt="现场实拍证件预览"
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <p className={`flex items-center justify-center gap-1.5 text-xs ${uiSurfaces.statusSuccess}`}>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {previewSimulated ? '已生成预览示例照片（未上传服务器）' : '上传时将自动加防盗水印并加密隔离存储'}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={retakePhoto}
                      disabled={submitting}
                      className={`${uiSurfaces.buttonSecondary} min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5`}
                    >
                      <RefreshCw className="h-4 w-4" />
                      重新拍摄
                    </button>
                    <LoadingButton
                      type="button"
                      loading={submitting}
                      loadingLabel="正在加密上传"
                      onClick={() => void handleSubmit()}
                      className={`${uiSurfaces.buttonPrimary} min-h-[44px] flex-1`}
                    >
                      确认提交审核
                    </LoadingButton>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-muted)] aspect-[4/3] flex items-center justify-center">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                    />
                    {cameraActive && (
                      <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-dashed border-white/80" />
                    )}
                    {!cameraActive && (
                      <div className="px-6 text-center space-y-2">
                        <Camera className={`mx-auto h-8 w-8 ${uiSurfaces.mutedText}`} />
                        <p className={`text-xs ${uiSurfaces.textSecondary}`}>
                          点击下方按钮启用摄像头现场实拍
                        </p>
                      </div>
                    )}
                  </div>

                  {!cameraActive ? (
                    <div className="flex flex-col gap-2">
                      <LoadingButton
                        type="button"
                        loading={cameraLoading}
                        loadingLabel="正在打开相机"
                        onClick={() => void startCamera(facingMode)}
                        className={`${uiSurfaces.buttonPrimary} w-full min-h-[44px]`}
                      >
                        <Camera className="h-4 w-4" />
                        打开相机实拍
                      </LoadingButton>
                      {previewMode && (
                        <button
                          type="button"
                          onClick={simulatePreviewCapture}
                          className={`${uiSurfaces.buttonSecondary} w-full min-h-[44px] text-xs`}
                        >
                          模拟实拍完成（无摄像头预览用）
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void switchCamera()}
                        aria-label="切换前后摄像头"
                        className={`${uiSurfaces.buttonSecondary} min-h-[44px] px-3.5 inline-flex items-center justify-center gap-1.5`}
                      >
                        <SwitchCamera className="h-4 w-4" />
                        切换镜头
                      </button>
                      <button
                        type="button"
                        onClick={capturePhoto}
                        className={`${uiSurfaces.buttonPrimary} min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5`}
                      >
                        <Camera className="h-4 w-4" />
                        拍摄证件
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {mode === 'direct' && captureTab === 'qr' && (
            <div className="rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4 text-center space-y-3">
              {qrError && (
                <div role="alert" className="rounded-xl border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3 py-2 text-xs text-[var(--brand-color-error-text)]">
                  {qrError}
                </div>
              )}

              {qrStatus === 'uploaded' ? (
                <div className="py-4 space-y-2">
                  <CheckCircle2 className="mx-auto h-10 w-10 text-[var(--brand-color-success-text)]" />
                  <p className={`text-sm font-medium ${uiSurfaces.titleText}`}>已收到手机实拍证件</p>
                  <p className={`text-xs tabular-nums ${uiSurfaces.mutedText}`}>审核通过后即可使用超 ¥1,000 先货后款/授信下单。</p>
                </div>
              ) : qrLoading ? (
                <p className={`py-8 text-xs ${uiSurfaces.mutedText}`}>正在生成一次性实拍二维码…</p>
              ) : previewMode ? (
                <div className="py-3 space-y-2.5">
                  <div className="mx-auto flex h-44 w-44 items-center justify-center rounded-xl border border-dashed border-[var(--brand-color-border-strong)] bg-[var(--brand-color-bg-container)] p-3">
                    <div className="space-y-1 text-center">
                      <QrCode className={`mx-auto h-10 w-10 ${uiSurfaces.textInteractive}`} />
                      <p className={`text-[11px] ${uiSurfaces.mutedText}`}>预览模式二维码占位</p>
                      <p className={`text-[11px] ${uiSurfaces.mutedText}`}>真实环境扫码直达手机实拍页</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQrStatus('uploaded');
                      onSubmitted({ kycStatus: 'pending', docType });
                    }}
                    className={`${uiSurfaces.buttonSecondary} min-h-[44px] px-4 text-xs`}
                  >
                    模拟手机已完成实拍上传
                  </button>
                </div>
              ) : qrSession?.qrDataUrl ? (
                <div className="space-y-2.5">
                  <div className="mx-auto w-fit rounded-xl border border-[var(--brand-color-border)] bg-white p-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={qrSession.qrDataUrl} alt="手机扫码实拍二维码" className="h-44 w-44" />
                  </div>
                  <p className={`flex items-center justify-center gap-1.5 text-xs ${uiSurfaces.titleText}`}>
                    <Smartphone className="h-4 w-4 text-[var(--brand-color-text-interactive)]" />
                    请使用手机浏览器或微信扫码现场拍摄
                  </p>
                  <p className={`text-xs ${uiSurfaces.mutedText}`}>
                    {qrStatus === 'expired'
                      ? '二维码已过期，请点击下方重新生成。'
                      : '有效期 15 分钟；手机拍摄上传后本页将自动更新。'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void createQrSession()}
                    className={`${uiSurfaces.buttonSecondary} min-h-[44px] px-4 text-xs inline-flex items-center justify-center gap-1.5`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    刷新二维码
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void createQrSession()}
                  className={`${uiSurfaces.buttonPrimary} min-h-[44px] px-4 text-xs`}
                >
                  生成实拍二维码
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {submitError && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3.5 py-2.5 text-xs text-[var(--brand-color-error-text)]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      {onCancel && (
        <div className="pt-1 flex justify-end">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onCancel();
            }}
            className={`${uiSurfaces.buttonGhost} min-h-[44px] px-4 text-xs`}
          >
            暂不认证
          </button>
        </div>
      )}
    </div>
  );
}
