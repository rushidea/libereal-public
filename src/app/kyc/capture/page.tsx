import type { Metadata } from 'next';
import { privatePageMetadata } from '@/lib/seo/robots';
import KycMobileCaptureClient from './KycMobileCaptureClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  ...privatePageMetadata,
  title: '科研证件现场实拍',
};

export default function KycCapturePage() {
  return <KycMobileCaptureClient />;
}
