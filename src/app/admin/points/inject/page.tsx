'use client';

import { Plus } from 'lucide-react';
import PointsManager from '@/components/admin/PointsManager';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function PointsInjectPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className={`text-2xl font-bold flex items-center gap-2 ${uiSurfaces.titleText}`}>
          <Plus className="w-5 h-5 text-brand-600" /> 蓝色积分注入（Blue Point）
        </h1>
        <p className={`text-sm mt-1 ${uiSurfaces.textSecondary}`}>
          向个人或课题组账户注入蓝色积分（Blue Point，100 积分 = ¥1.00），不设抵扣比例上限且永不过期。
        </p>
      </div>
      <PointsManager defaultTab="inject" />
    </div>
  );
}
