import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_CODE_ALPHABET,
  DOCUMENT_CODE_LENGTH,
  extractInquiryCaseRoot,
  extractOrderDocumentBody,
  formatChildDocumentId,
  formatInquiryLinkedOrderDocumentId,
  generateDirectOrderDocumentId,
  generateInquiryDocumentId,
  nextOrderScopedSequence,
  orderNumberSharesInquiry,
  randomDocumentCode,
  shanghaiDateStamp,
} from '@/data/document-number';

function scripted(values: string[]) {
  let index = 0;
  return (length: number) => {
    const value = values[Math.min(index, values.length - 1)] ?? '';
    index += 1;
    if (value.length !== length) throw new Error(`scripted token length ${value.length} != ${length}`);
    return value;
  };
}

const sampleDate = new Date('2026-12-20T16:30:00.000Z'); // 2026-12-21 00:30 Asia/Shanghai

describe('unified document number system', () => {
  it('uses an unambiguous 32-char alphabet and Shanghai YYYYMMDD date', () => {
    expect(DOCUMENT_CODE_ALPHABET).toHaveLength(32);
    for (const ambiguous of ['I', 'O', '0', '1']) {
      expect(DOCUMENT_CODE_ALPHABET.includes(ambiguous)).toBe(false);
    }
    expect(DOCUMENT_CODE_LENGTH).toBe(4);
    expect(shanghaiDateStamp(new Date('2026-12-20T15:59:59.999Z'))).toBe('20261220');
    expect(shanghaiDateStamp(sampleDate)).toBe('20261221');

    const generated = new Set(Array.from({ length: 20 }, () => randomDocumentCode(DOCUMENT_CODE_LENGTH)));
    expect(generated.size).toBeGreaterThanOrEqual(19);
    for (const code of generated) {
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    }
  });

  it('connects INQ -> ORD -> PO -> AS with a shared case root', () => {
    const inquiryId = generateInquiryDocumentId(sampleDate, scripted(['7K3M']));
    expect(inquiryId).toBe('INQ-20261221-7K3M');

    const order1 = formatInquiryLinkedOrderDocumentId(inquiryId, 1, sampleDate);
    const order2 = formatInquiryLinkedOrderDocumentId(inquiryId, 2, sampleDate);
    expect(order1).toBe('ORD-20261221-7K3M-1');
    expect(order2).toBe('ORD-20261221-7K3M-2');
    expect(orderNumberSharesInquiry(inquiryId, order1)).toBe(true);
    expect(orderNumberSharesInquiry(inquiryId, order2)).toBe(true);

    const directOrder = generateDirectOrderDocumentId(sampleDate, scripted(['9P4X']));
    expect(directOrder).toBe('ORD-20261221-9P4X');
    expect(orderNumberSharesInquiry(inquiryId, directOrder)).toBe(false);

    expect(formatChildDocumentId('PO', order1, 1, sampleDate)).toBe('PO-20261221-7K3M-1-01');
    expect(formatChildDocumentId('PO', order1, 2, sampleDate)).toBe('PO-20261221-7K3M-1-02');
    expect(formatChildDocumentId('PO', directOrder, 1, sampleDate)).toBe('PO-20261221-9P4X-01');
    expect(formatChildDocumentId('AS', order1, 1, sampleDate)).toBe('AS-20261221-7K3M-1-01');
    expect(formatChildDocumentId('AS', directOrder, 12, sampleDate)).toBe('AS-20261221-9P4X-12');
    expect(formatChildDocumentId('AS', order1, 100, sampleDate)).toBe('AS-20261221-7K3M-1-100');
  });

  it('keeps legacy formats compatible without rewriting historical IDs', () => {
    expect(extractInquiryCaseRoot('INQ-20261221-7K3M')).toBe('20261221-7K3M');
    expect(extractInquiryCaseRoot('INQ-7K3M9Q2P')).toBe('7K3M9Q2P');
    expect(extractInquiryCaseRoot('id_68011acc-6134-4f0a-9c2b-111111111111')).toBeNull();

    // Legacy random INQ -> new ORD keeps ORD- prefix and links to original case root
    const fromLegacyInq = formatInquiryLinkedOrderDocumentId('INQ-7K3M9Q2P', 1, sampleDate);
    expect(fromLegacyInq).toBe('ORD-7K3M9Q2P-1');
    expect(orderNumberSharesInquiry('INQ-7K3M9Q2P', fromLegacyInq)).toBe(true);
    expect(orderNumberSharesInquiry('INQ-7K3M9Q2P', 'INQ-7K3M9Q2P-K7MP')).toBe(true);

    // Legacy UUID inquiry -> new ORD gets fresh YYYYMMDD-XXXX case root + seq
    const legacyUuid = 'id_68011acc-6134-4f0a-9c2b-111111111111';
    const fromUuid = formatInquiryLinkedOrderDocumentId(legacyUuid, 3, sampleDate, scripted(['W3HX']));
    expect(fromUuid).toBe('ORD-20261221-W3HX-3');
    expect(orderNumberSharesInquiry(legacyUuid, `${legacyUuid}-K7MP`)).toBe(true);
    expect(orderNumberSharesInquiry(legacyUuid, 'ORD-20261221-001')).toBe(false);

    // Order body extraction for PO / AS across legacy formats
    expect(extractOrderDocumentBody('ORD-20261221-7K3M-1')).toBe('20261221-7K3M-1');
    expect(extractOrderDocumentBody('ORD-20261221-9P4X')).toBe('20261221-9P4X');
    expect(extractOrderDocumentBody('ORD-20261221-001')).toBe('20261221-001');
    expect(extractOrderDocumentBody('INQ-7K3M9Q2P-K7MP')).toBe('7K3M9Q2P-K7MP');
    expect(extractOrderDocumentBody('ORD-7K3M9Q2P-1')).toBe('7K3M9Q2P-1');
    expect(extractOrderDocumentBody('legacy_order_id')).toBeNull();

    expect(formatChildDocumentId('PO', 'ORD-20261221-001', 1, sampleDate)).toBe('PO-20261221-001-01');
    expect(formatChildDocumentId('PO', 'INQ-7K3M9Q2P-K7MP', 2, sampleDate)).toBe('PO-7K3M9Q2P-K7MP-02');
    expect(formatChildDocumentId('AS', 'legacy_order_id', 1, sampleDate, scripted(['M4NP']))).toBe('AS-20261221-M4NP-01');
  });

  it('computes monotonic child sequences even when mixed with legacy UUID/cuid IDs', () => {
    expect(nextOrderScopedSequence([], 'PO')).toBe(1);
    expect(nextOrderScopedSequence(['PO-550e8400-e29b-41d4-a716-446655440000'], 'PO')).toBe(2);
    expect(nextOrderScopedSequence(['PO-20261221-7K3M-1-01', 'PO-20261221-7K3M-1-04'], 'PO')).toBe(5);
    expect(nextOrderScopedSequence(['AS-20261221-7K3M-1-01', 'cm4x9abcde'], 'AS')).toBe(3);
  });

  it('rejects invalid codes and non-positive sequences', () => {
    expect(() => generateInquiryDocumentId(sampleDate, scripted(['0000']))).toThrow('INVALID_INQUIRY_CODE');
    expect(() => generateDirectOrderDocumentId(sampleDate, scripted(['IIII']))).toThrow('INVALID_ORDER_CODE');
    expect(() => formatInquiryLinkedOrderDocumentId('INQ-20261221-7K3M', 0, sampleDate)).toThrow('INVALID_INQUIRY_ORDER_SEQ');
    expect(() => formatChildDocumentId('PO', 'ORD-20261221-7K3M-1', 0, sampleDate)).toThrow('INVALID_CHILD_DOCUMENT_SEQ');
  });
});
