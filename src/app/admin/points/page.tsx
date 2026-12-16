'use client';

import { Sigma } from 'lucide-react';
import PointsManager from '@/components/admin/PointsManager';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function PointsAdjustPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className={`text-2xl font-bold flex items-center gap-2 ${uiSurfaces.titleText}`}>
          <Sigma className="w-5 h-5 text-brand-600" /> 消费返利积分调整（Green Point）
        </h1>
        <p className={`text-sm mt-1 ${uiSurfaces.textSecondary}`}>
          手动调整单个或批量用户的消费返利积分（Green Point）数量（100 积分 = ¥1.00）；蓝色积分（Blue Point）请在「蓝色积分注入」操作。
        </p>
      </div>
      <PointsManager defaultTab="adjust" />
    </div>
  );
}
