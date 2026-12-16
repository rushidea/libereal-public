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
    <LegalConsentChecklist
      context="register"
      acceptedIds={acceptedIds}
      onChange={setAcceptedIds}
    />
  );
}

describe('LegalConsentChecklist', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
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

  it('forces modal reading with red highlights and scroll-to-bottom lock on register checkbox click', async () => {
    mockDocuments(REGISTER_DOCS);
    render(<ControlledRegisterChecklist />);

    const privacyCheckbox = await waitFor(() =>
      screen.getByRole('checkbox', { name: /隐私政策/ }) as HTMLInputElement,
    );
    expect(privacyCheckbox.checked).toBe(false);

    // Clicking the unchecked box opens the modal without immediately checking the box.
    fireEvent.click(privacyCheckbox);
    expect(privacyCheckbox.checked).toBe(false);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/以下标红条款涉及您的个人信息收集范围/)).toBeInTheDocument();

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
    expect(screen.getAllByText(/机构或生产经营用途采购的试剂/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(termsCheckbox.checked).toBe(false);
  });
});
