import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import SupportClient from './SupportClient';

type SupportPageProps = {
  searchParams: Promise<{
    tab?: string | string[];
    calculator?: string | string[];
  }>;
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SupportPage({ searchParams }: SupportPageProps) {
  await connection();
  const params = await searchParams;
  const tab = firstParam(params.tab);
  const calculator = firstParam(params.calculator);

  if (tab === 'calculators') {
    redirect(
      calculator
        ? `/research-tools/calculators?calculator=${encodeURIComponent(calculator)}`
        : '/research-tools/calculators',
    );
  }
  if (tab === 'spectra') {
    redirect('/research-tools/spectra');
  }
  if (tab === 'cd-markers') {
    redirect('/research-tools/cd-markers');
  }
  if (tab === 'buffers') {
    redirect('/protocols?tab=buffers');
  }
  if (tab === 'protocols') {
    redirect('/protocols');
  }
  if (tab === 'faqs') {
    redirect('/faq');
  }

  return <SupportClient />;
}
