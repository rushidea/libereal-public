'use client';

import { FileText } from 'lucide-react';
import PointsManager from '@/components/admin/PointsManager';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function PointsLogsPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className={`text-2xl font-bold flex items-center gap-2 ${uiSurfaces.titleText}`}>
          <FileText className="w-5 h-5 text-brand-600" /> 积分日志
        </h1>
        <p className={`text-sm mt-1 ${uiSurfaces.textSecondary}`}>
          按钱包类型查看消费返利积分（Green Point）、蓝色积分（Blue Point）与历史积分变动记录，支持撤销管理员调整。
        </p>
      </div>
      <PointsManager defaultTab="logs" />
    </div>
  );
}
