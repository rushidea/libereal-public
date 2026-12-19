import { prisma } from '@/lib/prisma';
import type { CarrierCode } from './types';

export type CarrierApiLogEntry = {
  carrierCode: CarrierCode | string;
  requestId: string;
  serviceCode: string;
  batchSize: number;
  apiResultCode: string | null;
  errorCode: string | null;
  latencyMs: number;
  isSuccess: boolean;
};

export async function recordCarrierApiLog(entry: CarrierApiLogEntry): Promise<void> {
  try {
    await prisma.sfApiLog.create({
      data: {
        carrierCode: entry.carrierCode || 'SF',
        requestId: entry.requestId,
        serviceCode: entry.serviceCode,
        batchSize: entry.batchSize,
        apiResultCode: entry.apiResultCode,
        errorCode: entry.errorCode,
        latencyMs: entry.latencyMs,
        isSuccess: entry.isSuccess,
      },
    });
  } catch {
    // Audit logging must not crash tracking queries.
  }
}
