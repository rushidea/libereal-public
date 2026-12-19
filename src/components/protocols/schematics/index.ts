import {
  PROTOCOL_TO_SCHEMATIC_ID,
  type ProtocolSchematicEntry,
  type ProtocolSchematicId,
} from './schematic-types';
import { schematicsGroupA } from './schematics-group-a';
import { schematicsGroupB } from './schematics-group-b';
import { schematicsGroupC } from './schematics-group-c';
import { schematicsGroupD } from './schematics-group-d';

export { PROTOCOL_TO_SCHEMATIC_ID };
export type { ProtocolSchematicEntry, ProtocolSchematicId };

export const ALL_PROTOCOL_SCHEMATICS: readonly ProtocolSchematicEntry[] = [
  ...schematicsGroupA,
  ...schematicsGroupB,
  ...schematicsGroupC,
  ...schematicsGroupD,
];

const schematicByIdMap = new Map<ProtocolSchematicId, ProtocolSchematicEntry>(
  ALL_PROTOCOL_SCHEMATICS.map((entry) => [entry.id, entry]),
);

export function getSchematicById(
  id: string | undefined,
): ProtocolSchematicEntry | undefined {
  if (!id) return undefined;
  return schematicByIdMap.get(id as ProtocolSchematicId);
}

export function getSchematicForProtocol(
  protocolId: string,
  explicitSchematicId?: string,
): ProtocolSchematicEntry | undefined {
  const resolvedId = explicitSchematicId ?? PROTOCOL_TO_SCHEMATIC_ID[protocolId];
  return getSchematicById(resolvedId);
}
