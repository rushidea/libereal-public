import { querySfRoutes } from '@/lib/sf-express/client';
import {
  getSfConfig,
  hasSfCredentials,
  SF_MAX_BATCH_SIZE,
  type SfConfig,
} from '@/lib/sf-express/config';
import { classifySfNode } from '@/lib/sf-express/status-dictionary';
import type {
  AdapterBatchResult,
  AdapterQueryItem,
  CarrierAdapter,
} from '../types';

export function createSfCarrierAdapter(configOverride?: SfConfig): CarrierAdapter {
  return {
    code: 'SF',
    maxBatchSize: SF_MAX_BATCH_SIZE,
    requiresPhoneLast4: true,
    isEnabled() {
      return (configOverride ?? getSfConfig()).enabled;
    },
    hasCredentials() {
      return hasSfCredentials(configOverride ?? getSfConfig());
    },
    classifyNode(node) {
      return classifySfNode(node);
    },
    async queryRoutes(
      items: ReadonlyArray<AdapterQueryItem>,
      options?: { fetchImpl?: typeof fetch },
    ): Promise<AdapterBatchResult> {
      const config = configOverride ?? getSfConfig();
      return querySfRoutes(items, {
        config,
        fetchImpl: options?.fetchImpl,
      });
    },
  };
}

export const sfCarrierAdapter: CarrierAdapter = createSfCarrierAdapter();
