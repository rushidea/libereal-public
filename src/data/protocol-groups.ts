import { PROTOCOL_DISCIPLINE_GROUPS } from './protocol-taxonomy';

export const PROTOCOL_GROUPS = PROTOCOL_DISCIPLINE_GROUPS;

export type ProtocolGroup = (typeof PROTOCOL_GROUPS)[number];
export type ProtocolGroupId = ProtocolGroup['id'];

export function getProtocolGroupById(id: string | null): ProtocolGroup | null {
  if (!id) return null;
  return PROTOCOL_GROUPS.find((group) => group.id === id) ?? null;
}
