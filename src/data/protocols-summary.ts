import {
  Dna,
  Activity,
  Brain,
  Microscope,
  BarChart3,
  FlaskConical,
  BookOpen,
  Droplets,
  CircleDot,
} from 'lucide-react';
import { PROTOCOL_CATEGORY_ORDER } from './protocol-taxonomy';
import { PROTOCOL_SUMMARY_ITEMS } from './protocols-summary-data';

export type ProtocolSummary = {
  id: string;
  title: string;
  category: string;
  icon: string;
  iconColor: string;
  bgColor: string;
  difficulty: '基础' | '中级' | '高级';
  duration: string;
  description: string;
  aliases?: string[];
};

const iconMap: Record<string, React.ElementType> = {
  Dna,
  Activity,
  Brain,
  Microscope,
  BarChart3,
  FlaskConical,
  BookOpen,
  Droplets,
  CircleDot,
};

export function getIcon(iconName: string): React.ElementType {
  return iconMap[iconName] || Dna;
}

export const protocolSummaries: ProtocolSummary[] = PROTOCOL_SUMMARY_ITEMS;

function normalizeProtocolSearchToken(value: string): string {
  return value.toLowerCase().replace(/[\s\-_/'"’()（）+]/g, '');
}

/** Matches a protocol across id, title, description, category, and common scientific aliases. */
export function matchesProtocolQuery(protocol: ProtocolSummary, rawQuery: string): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return true;

  const lower = trimmed.toLowerCase();
  const compact = normalizeProtocolSearchToken(trimmed);
  const candidates = [
    protocol.id,
    protocol.title,
    protocol.description,
    protocol.category,
    ...(protocol.aliases ?? []),
  ];

  return candidates.some((candidate) => {
    const candidateLower = candidate.toLowerCase();
    if (candidateLower.includes(lower)) return true;
    return compact.length > 0 && normalizeProtocolSearchToken(candidate).includes(compact);
  });
}

const categoryIcons: Record<string, React.ElementType> = {
  蛋白检测: Activity,
  免疫检测: Droplets,
  细胞培养: FlaskConical,
  细胞成像: Microscope,
  细胞结构与功能: Microscope,
  分子生物学: Dna,
  蛋白研究: Brain,
  细胞分析: BarChart3,
  单细胞分析: Activity,
  磁珠分选: Activity,
  放射免疫: Activity,
  细胞分离: FlaskConical,
  动物与模式生物: Activity,
  细胞代谢: FlaskConical,
  病毒与递送: Dna,
  植物生物学: FlaskConical,
};

export const protocolCategories = [
  { name: '全部', icon: BookOpen, count: protocolSummaries.length },
  ...PROTOCOL_CATEGORY_ORDER.map((name) => ({
    name,
    icon: categoryIcons[name] || Dna,
    count: protocolSummaries.filter((p) => p.category === name).length,
  })),
];
