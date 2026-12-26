'use client';

import { useSearchParams } from 'next/navigation';
import CalculatorsPanel from '@/components/calculators/CalculatorsPanel';
import { isCalculatorType } from '@/components/calculators/CalculatorSelector';

export default function ResearchToolsCalculatorsClient() {
  const searchParams = useSearchParams();
  const calculatorParam = searchParams.get('calculator');
  const initialCalculatorType = isCalculatorType(calculatorParam) ? calculatorParam : undefined;

  return (
    <CalculatorsPanel
      key={initialCalculatorType ?? 'default'}
      initialType={initialCalculatorType}
    />
  );
}
