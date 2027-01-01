'use client';

import { useState } from 'react';
import { FileText, Mail, ShieldAlert } from 'lucide-react';
import BusinessLettersManager from '@/components/admin/BusinessLettersManager';
import MailDeliveryLogsPanel from '@/components/admin/MailDeliveryLogsPanel';
import { AdminPageHeader, useAdminAccess } from '@/components/admin/workbench';
import { workbenchControl, workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type AdminMailCenterProps = {
  defaultSection?: 'letters' | 'logs';
  initialReviewId?: string;
  initialReference?: string;
  initialTab?: string;
  initialInquiryId?: string;
  initialQuery?: string;
  initialView?: string;
  initialLogQuery?: string;
  initialTaskId?: string;
  initialTargetType?: string;
  initialTargetId?: string;
};

type LetterNavState = {
  reviewId: string;
  reference: string;
  tab: string;
  inquiryId: string;
  query: string;
  view: string;
  nonce: number;
};

type LogNavState = {
  query: string;
  taskId: string;
  targetType: string;
  targetId: string;
  nonce: number;
};

export default function AdminMailCenter({
  defaultSection = 'letters',
  initialReviewId = '',
  initialReference = '',
  initialTab = '',
  initialInquiryId = '',
  initialQuery = '',
  initialView = '',
  initialLogQuery = '',
  initialTaskId = '',
  initialTargetType = '',
  initialTargetId = '',
}: AdminMailCenterProps) {
  const { can, loaded: accessLoaded } = useAdminAccess();
  const canAccessLetters = can('inquiries.read') || can('content.read');
  const canAccessLogs = can('audit.read');

  const [activeSection, setActiveSection] = useState<'letters' | 'logs'>(defaultSection);
  const [letterNav, setLetterNav] = useState<LetterNavState>({
    reviewId: initialReviewId,
    reference: initialReference,
    tab: initialTab,
    inquiryId: initialInquiryId,
    query: initialQuery,
    view: initialView,
    nonce: 0,
  });
  const [logNav, setLogNav] = useState<LogNavState>({
    query: initialLogQuery,
    taskId: initialTaskId,
    targetType: initialTargetType,
    targetId: initialTargetId,
    nonce: 0,
  });

  if (!accessLoaded) {
    return (
      <div className="space-y-5">
        <AdminPageHeader
          title="邮件中心"
          description="正在核对访问权限…"
        />
        <div className={`rounded-[var(--brand-border-radius-lg)] px-4 py-8 text-center text-sm ${uiSurfaces.panel} ${uiSurfaces.mutedText}`}>
          正在加载邮件中心权限配置…
        </div>
      </div>
    );
  }

  if (!canAccessLetters && !canAccessLogs) {
    return (
      <div className="space-y-5">
        <AdminPageHeader
          title="邮件中心"
          description="统一管理供应商商务信函与全站系统外发邮件记录。"
        />
        <div role="alert" className={`flex items-center gap-2 rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusWarning}`}>
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>当前账号没有邮件中心查看权限，需要询价/内容读取或审计日志权限。</span>
        </div>
      </div>
    );
  }

  const effectiveSection: 'letters' | 'logs' = canAccessLetters && canAccessLogs
    ? activeSection
    : canAccessLetters
      ? 'letters'
      : 'logs';

  const headerDescription = canAccessLetters && canAccessLogs
    ? '统一管理供应商商务信函起草审批，并追踪全站系统外发邮件与 Resend 送达回执。'
    : canAccessLetters
      ? '集中管理 AI 专员与人工生成的全部商务邮件；支持状态分流、按需预览发送、草稿作废及通讯录/模板维护。'
      : '统一追踪全站系统事件触发的外发邮件与 Resend 送达回执；密码重置、安全验证码等敏感正文自动脱敏。';

  const handleInspectMailTrace = (params: { q: string; targetType?: string; targetId?: string }) => {
    setLogNav((prev) => ({
      query: params.q,
      taskId: '',
      targetType: params.targetType ?? '',
      targetId: params.targetId ?? '',
      nonce: prev.nonce + 1,
    }));
    setActiveSection('logs');
  };

  const handleOpenBusinessLetter = (letterIdOrQuery: string) => {
    setLetterNav((prev) => ({
      reviewId: '',
      reference: '',
      tab: 'records',
      inquiryId: '',
      query: letterIdOrQuery,
      view: 'all',
      nonce: prev.nonce + 1,
    }));
    setActiveSection('letters');
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="邮件中心"
        description={headerDescription}
      />

      {canAccessLetters && canAccessLogs && (
        <nav
          aria-label="邮件中心模块切换"
          className={`inline-flex w-full flex-wrap gap-1.5 rounded-[var(--brand-border-radius-lg)] p-1.5 sm:w-auto ${uiSurfaces.toolbar}`}
        >
          <button
            type="button"
            aria-current={effectiveSection === 'letters' ? 'page' : undefined}
            onClick={() => setActiveSection('letters')}
            className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[var(--brand-border-radius)] px-4 py-2 text-sm font-medium sm:min-h-[38px] sm:flex-none ${workbenchControl} ${
              effectiveSection === 'letters'
                ? workbenchSelected
                : `${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`
            }`}
          >
            <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>商务信函</span>
          </button>
          <button
            type="button"
            aria-current={effectiveSection === 'logs' ? 'page' : undefined}
            onClick={() => setActiveSection('logs')}
            className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[var(--brand-border-radius)] px-4 py-2 text-sm font-medium sm:min-h-[38px] sm:flex-none ${workbenchControl} ${
              effectiveSection === 'logs'
                ? workbenchSelected
                : `${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`
            }`}
          >
            <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>全站发信追溯</span>
          </button>
        </nav>
      )}

      {effectiveSection === 'letters' ? (
        <BusinessLettersManager
          key={`letters:${letterNav.nonce}:${letterNav.reviewId}:${letterNav.reference}:${letterNav.tab}:${letterNav.inquiryId}:${letterNav.view}:${letterNav.query}`}
          initialReviewId={letterNav.reviewId}
          initialReference={letterNav.reference}
          initialTab={letterNav.tab}
          initialInquiryId={letterNav.inquiryId}
          initialQuery={letterNav.query}
          initialView={letterNav.view}
          onInspectMailTrace={canAccessLogs ? handleInspectMailTrace : undefined}
        />
      ) : (
        <MailDeliveryLogsPanel
          key={`logs:${logNav.nonce}:${logNav.taskId}:${logNav.targetType}:${logNav.targetId}:${logNav.query}`}
          embedded
          initialQuery={logNav.query}
          initialTaskId={logNav.taskId}
          initialTargetType={logNav.targetType}
          initialTargetId={logNav.targetId}
          onOpenBusinessLetter={canAccessLetters ? handleOpenBusinessLetter : undefined}
        />
      )}
    </div>
  );
}
