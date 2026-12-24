import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LegalConsentChecklist from '@/components/legal/LegalConsentChecklist';

const CHECKOUT_DOCS = [
  {
    id: 'site-sales-terms',
    version: '2026-07-17.3',
    title: '销售条款和条件',
    category: 'site',
    kind: 'site',
    description: null,
    sitePath: '/legal/sales-terms',
    downloadUrl: '/legal/sales-terms',
    requireRegister: false,
    requireCheckout: true,
    showOnLegalPage: true,
    showOnOpenPlatform: false,
    sortOrder: 3,
  },
];

const REGISTER_DOCS = [
  {
    id: 'site-privacy',
    version: '2025-01-01',
    title: '隐私政策',
    category: 'site',
    kind: 'site',
    description: '说明我们如何收集、使用与保护您的个人信息。',
    sitePath: '/privacy',
    downloadUrl: '/privacy',
    requireRegister: true,
    requireCheckout: false,
    showOnLegalPage: true,
    showOnOpenPlatform: false,
    sortOrder: 1,
  },
  {
    id: 'site-terms',
    version: '2026-07-17.3',
    title: '网站使用条款',
    category: 'site',
    kind: 'site',
    description: '使用 LIBEREAL 网站服务的基本规则与责任边界。',
    sitePath: '/terms',
    downloadUrl: '/terms',
    requireRegister: true,
    requireCheckout: false,
    showOnLegalPage: true,
    showOnOpenPlatform: false,
    sortOrder: 2,
  },
];

function mockDocuments(docs: unknown[]) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    json: async () => ({ documents: docs }),
  }));
}

function ControlledRegisterChecklist() {
  const [acceptedIds, setAcceptedIds] = useState<string[]>([]);
  return (
    <div className="max-w-md">
      <LegalConsentChecklist
        context="register"
        acceptedIds={acceptedIds}
        onChange={setAcceptedIds}
      />
    </div>
  );
}

describe('LegalConsentChecklist', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.body.style.overflow = '';
  });

  it('shows the reagent return limitation beside the per-order checkbox', async () => {
    mockDocuments(CHECKOUT_DOCS);
    render(
      <LegalConsentChecklist
        context="checkout"
        acceptedIds={[]}
        onChange={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText('《销售条款和条件》')).toBeInTheDocument());
    expect(screen.getByText(/勾选即确认理解/)).toHaveTextContent('生活消费用途订单按法律规定处理');
  });

  it('portals a single responsive modal with red highlights and scroll-to-bottom lock on register click', async () => {
    mockDocuments(REGISTER_DOCS);
    const { container } = render(<ControlledRegisterChecklist />);

    const privacyCheckbox = await waitFor(() =>
      screen.getByRole('checkbox', { name: /隐私政策/ }) as HTMLInputElement,
    );
    expect(privacyCheckbox.checked).toBe(false);

    // Clicking the unchecked box opens the modal without immediately checking the box.
    fireEvent.click(privacyCheckbox);
    expect(privacyCheckbox.checked).toBe(false);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    // Portaled outside the narrow registration card directly under document.body.
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    expect(dialog.className).toContain('sm:max-w-3xl');
    expect(dialog.className).toContain('lg:max-w-4xl');
    expect(dialog.className).toContain('xl:max-w-5xl');

    // Single scroll pane renders clauses directly without a separate top summary box.
    expect(screen.queryByText(/以下标红条款涉及您的个人信息收集范围/)).not.toBeInTheDocument();
    expect(screen.getByText(/标红内容为重要条款/)).toBeInTheDocument();
    expect(screen.getByText(/留存网络日志不少于 6 个月（180 天）/).closest('li')).toHaveClass('text-[var(--brand-color-error-text)]');

    const confirmBtn = screen.getByRole('button', { name: /我已阅读并同意《隐私政策》/ }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    // Simulate scrolling the modal body to the bottom.
    const scrollBody = screen.getByTestId('legal-modal-scroll-body');
    Object.defineProperty(scrollBody, 'scrollHeight', { value: 900, configurable: true });
    Object.defineProperty(scrollBody, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(scrollBody, 'scrollTop', { value: 600, writable: true, configurable: true });
    fireEvent.scroll(scrollBody);

    await waitFor(() => expect(confirmBtn.disabled).toBe(false));
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(privacyCheckbox.checked).toBe(true);
  });

  it('keeps checkbox unchecked when cancelling the forced legal modal', async () => {
    mockDocuments(REGISTER_DOCS);
    render(<ControlledRegisterChecklist />);

    const termsCheckbox = await waitFor(() =>
      screen.getByRole('checkbox', { name: /网站使用条款/ }) as HTMLInputElement,
    );
    fireEvent.click(termsCheckbox);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const reagentClause = screen.getByText(/机构或生产经营用途采购的试剂/);
    expect(reagentClause.closest('li')).toHaveClass('text-[var(--brand-color-error-text)]');
    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(termsCheckbox.checked).toBe(false);
  });

  it('reviews all unaccepted documents sequentially inside one modal flow', async () => {
    mockDocuments(REGISTER_DOCS);
    render(<ControlledRegisterChecklist />);

    const batchButton = await waitFor(() =>
      screen.getByRole('button', { name: '一键依次阅读并同意全部协议' }),
    );
    fireEvent.click(batchButton);

    expect(screen.getByText('第 1 / 2 份协议')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '请仔细阅读《隐私政策》' })).toBeInTheDocument();

    const scrollBody1 = screen.getByTestId('legal-modal-scroll-body');
    Object.defineProperty(scrollBody1, 'scrollHeight', { value: 900, configurable: true });
    Object.defineProperty(scrollBody1, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(scrollBody1, 'scrollTop', { value: 600, writable: true, configurable: true });
    fireEvent.scroll(scrollBody1);

    const nextBtn = screen.getByRole('button', { name: '同意《隐私政策》并继续阅读下一份' }) as HTMLButtonElement;
    await waitFor(() => expect(nextBtn.disabled).toBe(false));
    fireEvent.click(nextBtn);

    await waitFor(() => expect(screen.getByText('第 2 / 2 份协议')).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: '请仔细阅读《网站使用条款》' })).toBeInTheDocument();

    const scrollBody2 = screen.getByTestId('legal-modal-scroll-body');
    Object.defineProperty(scrollBody2, 'scrollHeight', { value: 900, configurable: true });
    Object.defineProperty(scrollBody2, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(scrollBody2, 'scrollTop', { value: 600, writable: true, configurable: true });
    fireEvent.scroll(scrollBody2);

    const finalBtn = screen.getByRole('button', { name: '我已阅读并同意《网站使用条款》' }) as HTMLButtonElement;
    await waitFor(() => expect(finalBtn.disabled).toBe(false));
    fireEvent.click(finalBtn);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((screen.getByRole('checkbox', { name: /隐私政策/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: /网站使用条款/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole('button', { name: '一键依次阅读并同意全部协议' })).not.toBeInTheDocument();
  });
});
