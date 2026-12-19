import {
  Beaker,
  Droplets,
  Activity,
  Dna,
  Brain,
  Microscope,
  Factory,
  FlaskConical,
} from 'lucide-react';
import { buffers, type BufferDetail } from './buffers-detail';

export type BufferSummary = {
  id: string;
  name: string;
  category: string;
  icon: string;
  iconColor: string;
  bgColor: string;
  description: string;
  aliases?: string[];
  concentrationMultipliers?: number[];
};

const iconMap: Record<string, React.ElementType> = {
  Beaker,
  Droplets,
  Activity,
  Dna,
  Brain,
  Microscope,
  Factory,
  FlaskConical,
};

const iconToName = new Map<React.ElementType, string>(
  Object.entries(iconMap).map(([name, icon]) => [icon, name]),
);

export function getBufferIcon(iconName: string): React.ElementType {
  return iconMap[iconName] || Beaker;
}

function toSummary(buffer: BufferDetail): BufferSummary {
  return {
    id: buffer.id,
    name: buffer.name,
    category: buffer.category,
    icon: iconToName.get(buffer.icon) || 'Beaker',
    iconColor: buffer.iconColor,
    bgColor: buffer.bgColor,
    description: buffer.description,
    aliases: buffer.aliases,
    concentrationMultipliers: buffer.concentrationMultipliers,
  };
}

function normalizeBufferSearchToken(value: string): string {
  return value.toLowerCase().replace(/[\s\-_/'"’]/g, '');
}

/** Matches a buffer card across id, title, description, category, and common aliases. */
export function matchesBufferQuery(buffer: BufferSummary, rawQuery: string): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return true;

  const lower = trimmed.toLowerCase();
  const compact = normalizeBufferSearchToken(trimmed);
  const candidates = [
    buffer.id,
    buffer.name,
    buffer.description,
    buffer.category,
    ...(buffer.aliases ?? []),
  ];

  return candidates.some((candidate) => {
    const candidateLower = candidate.toLowerCase();
    if (candidateLower.includes(lower)) return true;
    return compact.length > 0 && normalizeBufferSearchToken(candidate).includes(compact);
  });
}

/** Card/list entries — derived from buffers-detail so counts stay in sync. */
export const bufferSummaries: BufferSummary[] = buffers.map(toSummary);

const categoryIcons: Record<string, React.ElementType> = {
  细胞培养: FlaskConical,
  免疫检测: Droplets,
  蛋白检测: Activity,
  分子生物学: Dna,
  蛋白研究: Brain,
  细胞成像: Microscope,
  细胞分离: Droplets,
};

const categoryOrder = [
  '细胞培养',
  '蛋白检测',
  '分子生物学',
  '细胞成像',
  '蛋白研究',
  '免疫检测',
  '细胞分离',
] as const;

export const bufferCategories = [
  { name: '全部', icon: Factory, count: bufferSummaries.length },
  ...categoryOrder.map((name) => ({
    name,
    icon: categoryIcons[name],
    count: bufferSummaries.filter((b) => b.category === name).length,
  })),
];
