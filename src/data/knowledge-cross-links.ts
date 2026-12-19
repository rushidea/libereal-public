import { getBufferById } from './buffers-detail';
import { getProtocolById, protocols } from './protocols-detail';
import { RESEARCH_TREND_CROSS_LINKS } from './protocol-shards/legacy-enrichment';
import { researchTrendTopics } from './research-trends-navigation';

export type CrossLinkedBuffer = {
  id: string;
  name: string;
  category: string;
};

export type CrossLinkedTrend = {
  id: string;
  label: string;
  href: string;
  sectionLabel: string;
};

export type CrossLinkedProtocol = {
  id: string;
  title: string;
  category: string;
  difficulty: '基础' | '中级' | '高级';
};

const researchTrendById = new Map(researchTrendTopics.map((item) => [item.id, item]));

export function getRelatedBuffersForProtocol(protocolId: string): CrossLinkedBuffer[] {
  const protocol = getProtocolById(protocolId);
  if (!protocol?.relatedBufferIds?.length) return [];

  const seen = new Set<string>();
  const results: CrossLinkedBuffer[] = [];

  for (const bufferId of protocol.relatedBufferIds) {
    if (seen.has(bufferId)) continue;
    const buffer = getBufferById(bufferId);
    if (!buffer) continue;
    seen.add(bufferId);
    results.push({
      id: buffer.id,
      name: buffer.name,
      category: buffer.category,
    });
  }

  return results;
}

export function getRelatedTrendsForProtocol(protocolId: string): CrossLinkedTrend[] {
  const protocol = getProtocolById(protocolId);
  if (!protocol) return [];

  const candidateTrendIds: string[] = [...(protocol.relatedTrendIds ?? [])];

  for (const [trendId, links] of Object.entries(RESEARCH_TREND_CROSS_LINKS)) {
    if (links.protocolIds.includes(protocolId)) {
      candidateTrendIds.push(trendId);
    }
  }

  const seen = new Set<string>();
  const results: CrossLinkedTrend[] = [];

  for (const trendId of candidateTrendIds) {
    if (seen.has(trendId)) continue;
    const trend = researchTrendById.get(trendId);
    if (!trend) continue;
    seen.add(trendId);
    results.push({
      id: trend.id,
      label: trend.label,
      href: trend.href,
      sectionLabel: `${trend.groupLabel} · ${trend.sectionLabel}`,
    });
    if (results.length >= 4) break;
  }

  return results;
}

export function getApplicableProtocolsForBuffer(bufferId: string): CrossLinkedProtocol[] {
  const buffer = getBufferById(bufferId);
  if (!buffer) return [];

  const seen = new Set<string>();
  const results: CrossLinkedProtocol[] = [];

  for (const explicit of buffer.relatedProtocols ?? []) {
    const protocol = getProtocolById(explicit.id);
    if (!protocol || seen.has(protocol.id)) continue;
    seen.add(protocol.id);
    results.push({
      id: protocol.id,
      title: protocol.title,
      category: protocol.category,
      difficulty: protocol.difficulty,
    });
  }

  for (const protocol of protocols) {
    if (seen.has(protocol.id)) continue;
    if (protocol.relatedBufferIds?.includes(bufferId)) {
      seen.add(protocol.id);
      results.push({
        id: protocol.id,
        title: protocol.title,
        category: protocol.category,
        difficulty: protocol.difficulty,
      });
    }
  }

  return results;
}

export function getWetLabLinksForResearchTrend(topicId: string): {
  protocols: CrossLinkedProtocol[];
  buffers: CrossLinkedBuffer[];
} {
  const mapping = RESEARCH_TREND_CROSS_LINKS[topicId];
  const candidateProtocolIds: string[] = [...(mapping?.protocolIds ?? [])];
  const candidateBufferIds: string[] = [...(mapping?.bufferIds ?? [])];

  for (const protocol of protocols) {
    if (protocol.relatedTrendIds?.includes(topicId)) {
      candidateProtocolIds.push(protocol.id);
    }
  }

  const seenProtocols = new Set<string>();
  const resolvedProtocols: CrossLinkedProtocol[] = [];
  for (const pid of candidateProtocolIds) {
    if (seenProtocols.has(pid)) continue;
    const protocol = getProtocolById(pid);
    if (!protocol) continue;
    seenProtocols.add(pid);
    resolvedProtocols.push({
      id: protocol.id,
      title: protocol.title,
      category: protocol.category,
      difficulty: protocol.difficulty,
    });
    if (resolvedProtocols.length >= 5) break;
  }

  const seenBuffers = new Set<string>();
  const resolvedBuffers: CrossLinkedBuffer[] = [];
  for (const bid of candidateBufferIds) {
    if (seenBuffers.has(bid)) continue;
    const buffer = getBufferById(bid);
    if (!buffer) continue;
    seenBuffers.add(bid);
    resolvedBuffers.push({
      id: buffer.id,
      name: buffer.name,
      category: buffer.category,
    });
    if (resolvedBuffers.length >= 4) break;
  }

  return {
    protocols: resolvedProtocols,
    buffers: resolvedBuffers,
  };
}
