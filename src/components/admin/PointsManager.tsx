'use client';

import { PointsAdjustPanel } from './points/PointsAdjustPanel';
import PointsInjectPanel from './points/PointsInjectPanel';
import { PointsLogsPanel } from './points/PointsLogsPanel';
import { PointsProductsPanel } from './points/PointsProductsPanel';
import { PointsRedemptionsPanel } from './points/PointsRedemptionsPanel';
import { PointsWorkbenchShell } from './points/PointsWorkbenchShell';
import { ResearchGroupsPanel } from './points/ResearchGroupsPanel';
import type { PointsTab } from './points/types';

const panels = {
  adjust: PointsAdjustPanel,
  inject: PointsInjectPanel,
  groups: ResearchGroupsPanel,
  logs: PointsLogsPanel,
  redemptions: PointsRedemptionsPanel,
  products: PointsProductsPanel,
};

export default function PointsManager({ defaultTab = 'adjust' }: { defaultTab?: PointsTab }) {
  const activeTab = Object.hasOwn(panels, defaultTab) ? defaultTab : 'adjust';
  const Panel = panels[activeTab];
  return <PointsWorkbenchShell activeTab={activeTab}><Panel /></PointsWorkbenchShell>;
}
