import type { NextRequest } from 'next/server';

export class MonitorFailure extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
export function monitorFail(status: number, code: string): never { throw new MonitorFailure(status, code); }

export async function boundedText(request: NextRequest, limit: number, { preserveBom = false } = {}) {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) monitorFail(413, 'monitor_request_too_large');
  const reader = request.body?.getReader();
  if (!reader) monitorFail(400, 'invalid_monitor_request');
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (signal.aborted) cancel();
    signal.throwIfAborted();
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.length;
      if (size > limit) { cancel(); monitorFail(413, 'monitor_request_too_large'); }
      chunks.push(value);
    }
    if (declared !== null && Number(declared) !== size) monitorFail(400, 'invalid_monitor_request');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: preserveBom }).decode(Buffer.concat(chunks));
  } catch (error) {
    if (error instanceof MonitorFailure) throw error;
    return monitorFail(400, 'invalid_monitor_request');
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}
