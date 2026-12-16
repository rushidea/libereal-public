import type { Metadata } from 'next';
import { privatePageMetadata } from '@/lib/seo/robots';
import RegisterCompleteClient from './RegisterCompleteClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  ...privatePageMetadata,
  title: '完善注册资料',
};

export default function RegisterCompletePage() {
  return <RegisterCompleteClient />;
}
