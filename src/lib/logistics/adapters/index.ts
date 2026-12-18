import { detectCarrierCode } from '../carrier-registry';
import type { CarrierAdapter, CarrierCode, TrackingMode } from '../types';
import { kyeCarrierAdapter } from './kye.adapter';
import { sfCarrierAdapter } from './sf.adapter';
import { ytoCarrierAdapter } from './yto.adapter';
import { ztoCarrierAdapter } from './zto.adapter';

const adapterRegistry = new Map<CarrierCode, CarrierAdapter>([
  ['SF', sfCarrierAdapter],
  ['ZTO', ztoCarrierAdapter],
  ['KYE', kyeCarrierAdapter],
  ['YTO', ytoCarrierAdapter],
]);

export function getCarrierAdapter(code: CarrierCode): CarrierAdapter | null {
  return adapterRegistry.get(code) ?? null;
}

export function listRegisteredAdapters(): CarrierAdapter[] {
  return [...adapterRegistry.values()];
}

export function registerCarrierAdapter(adapter: CarrierAdapter): void {
  adapterRegistry.set(adapter.code, adapter);
}

export function unregisterCarrierAdapter(code: CarrierCode): void {
  adapterRegistry.delete(code);
}

export function resolveCarrierTrackingMode(code: CarrierCode): TrackingMode {
  return adapterRegistry.has(code) ? 'api' : 'manual_link';
}

export function isApiTrackingSupported(
  carrier: string | null | undefined,
  trackingNumber?: string | null | undefined,
): boolean {
  const normalizedTracking = typeof trackingNumber === 'string' ? trackingNumber.trim() : '';
  if (!normalizedTracking) return false;
  const code = detectCarrierCode(carrier, normalizedTracking);
  return adapterRegistry.has(code);
}
