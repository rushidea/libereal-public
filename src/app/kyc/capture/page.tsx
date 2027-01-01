import type { Metadata } from 'next';
import { privatePageMetadata } from '@/lib/seo/robots';
import KycMobileCaptureClient from './KycMobileCaptureClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  ...privatePageMetadata,
  title: '身份认证',
};

export default function KycCapturePage() {
  return <KycMobileCaptureClient />;
}
