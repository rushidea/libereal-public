'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { LETTER_FIELDS, LETTER_STARTERS, LETTER_STATUS_LABELS, type LetterTemplate, type LetterFields } from '@/lib/business-letter-content';
import type { LetterDraft } from '@/lib/business-letters';
import type { LetterContact } from '@/lib/business-letter-contacts';
import BusinessLetterContacts from '@/components/admin/BusinessLetterContacts';
import { AdminFilterBar, adminErrorMessage, type AdminFilterGroup } from '@/components/admin/workbench';
import { workbenchControl, workbenchPrimaryHover } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';

const emptyFields: LetterFields = { salutation: '', business_reference: '', products: '', details: '', signature: '' };
type EditTemplate = Omit<LetterTemplate, 'id' | 'revision'> & { id?: string; revision?: number };
type ViewSnapshot = {
  message: { to: string[]; from: string; replyTo: string; subject: string; html: string; text: string };
  source: { reviewId: string; scope: { brand: string; catalogNumber: string; quantity: number } } | null;
  contact?: { companyName: string; contactName: string; revision: number };
};
type LetterResult = {
  providerMessageId?: string;
  error?: string;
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

export default function BusinessLettersManager({ initialReviewId = '', initialReference = '' }: {
  initialReviewId?: string;
  initialReference?: string;
} = {}) {
  const [templates, setTemplates] = useState<LetterTemplate[]>([]);
  const [letters, setLetters] = useState<LetterDraft[]>([]);
  const [rights, setRights] = useState({ canManage: false, canSend: false, canReadLetters: false });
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
  const [letterQuery, setLetterQuery] = useState('');
  const [letterStatus, setLetterStatus] = useState('');

  const invalidate = () => {
    setPreview(null);
    setConfirmed(false);
    setNotice('');
  };

  const load = useCallback(async () => {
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
    if (data?.canReadLetters) {
      const result = await fetch('/api/admin/business-letters', { cache: 'no-store' });
      const records = await result.json().catch(() => null);
      if (!result.ok) {
        throw new Error(adminErrorMessage(records?.error, { status: result.status, fallback: '信函记录加载失败' }));
      }
      setLetters(records?.letters ?? []);
    }
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : '加载失败'));
  }, [load]);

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

  const snapshot = parseLetterJson<ViewSnapshot>(preview?.snapshot);
  const previewResult = parseLetterJson<LetterResult>(preview?.result);
  const selected = templates.find((template) => template.id === templateId);
  const inputClass = `${uiSurfaces.input} ${workbenchControl} w-full p-2 text-sm`;
  const buttonClass = `${uiSurfaces.button} ${workbenchControl} px-3 py-2 text-sm disabled:opacity-50`;
  const primaryButtonClass = `${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} px-4 py-2 text-sm disabled:opacity-50`;

  const filteredLetters = useMemo(() => {
    const keyword = letterQuery.trim().toLowerCase();
    return letters.filter((letter) => {
      if (letterStatus && letter.status !== letterStatus) return false;
      if (!keyword) return true;
      return [letter.businessReference, letter.status, LETTER_STATUS_LABELS[letter.status]]
        .some((item) => item?.toLowerCase().includes(keyword));
    });
  }, [letters, letterQuery, letterStatus]);

  const letterFilterGroups: AdminFilterGroup[] = useMemo(
    () => [
      {
        id: 'letterStatus',
        label: '发送状态',
        value: letterStatus,
        options: [
          { value: '', label: '全部状态' },
          ...Object.entries(LETTER_STATUS_LABELS).map(([value, label]) => ({ value, label })),
        ],
        onChange: setLetterStatus,
      },
    ],
    [letterStatus],
  );

  return (
    <div className="space-y-6">
      {error && <p role="alert" className={`rounded-lg p-3 text-sm ${uiSurfaces.statusError}`}>{error}</p>}
      {notice && <p role="status" className={`rounded-lg p-3 text-sm ${uiSurfaces.statusSuccess}`}>{notice}</p>}

      <fieldset disabled={busy} className="space-y-6 disabled:opacity-70">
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
            onSelect={(selectedContact) => {
              setContact(selectedContact);
              setTo(selectedContact.email);
              setFields((current) => ({ ...current, salutation: selectedContact.salutation || `${selectedContact.contactName}：` }));
              invalidate();
              setNotice(`已选用 ${selectedContact.companyName} · ${selectedContact.contactName}，请在下方填写信函并预览。`);
            }}
          />
        )}

        <section className={`${uiSurfaces.panel} space-y-4 rounded-[var(--brand-border-radius-lg)] p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={`font-semibold ${uiSurfaces.titleText}`}>信函模板</h2>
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
                  await load();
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

        {rights.canSend && (
          <section className={`${uiSurfaces.panel} space-y-4 rounded-[var(--brand-border-radius-lg)] p-5`}>
            <h2 className={`font-semibold ${uiSurfaces.titleText}`}>填写信函</h2>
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
                  await load();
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
              <h2 className={`font-semibold ${uiSurfaces.titleText}`}>发送前预览</h2>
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
                      await load();
                      setNotice(LETTER_STATUS_LABELS[data.letter.status] || '请核对发送结果');
                    })
                  }
                >
                  确认并发送
                </button>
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

        {rights.canReadLetters && (
          <section className={`${uiSurfaces.panel} space-y-4 rounded-[var(--brand-border-radius-lg)] p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={`font-semibold ${uiSurfaces.titleText}`}>最近信函</h2>
              <button type="button" className={buttonClass} onClick={() => void operation(load)}>
                刷新记录
              </button>
            </div>
            <AdminFilterBar
              value={letterQuery}
              onSearch={setLetterQuery}
              placeholder="搜索业务编号或状态"
              groups={letterFilterGroups}
              onReset={() => {
                setLetterQuery('');
                setLetterStatus('');
              }}
            />
            {!filteredLetters.length && <p className={`text-sm ${uiSurfaces.mutedText}`}>暂无符合条件的信函记录。</p>}
            <ul className="divide-y divide-[var(--surface-border)]">
              {filteredLetters.map((letter) => (
                <li key={letter.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm tabular-nums">
                  <div>
                    <p className={uiSurfaces.titleText}>
                      {letter.businessReference} · {LETTER_STATUS_LABELS[letter.status] || letter.status}
                    </p>
                    <p className={`text-xs ${uiSurfaces.mutedText}`}>
                      {SHANGHAI_FORMATTER.format(new Date(letter.createdAt))} · {letter.origin === 'worker' ? '自动流程准备' : '人工准备'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={() => {
                      setPreview(letter);
                      setConfirmed(false);
                    }}
                  >
                    查看完整信函
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </fieldset>
    </div>
  );
}
