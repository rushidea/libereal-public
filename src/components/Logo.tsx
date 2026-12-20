'use client';

import Image from 'next/image';

export default function Logo({ className = '' }: { className?: string }) {
  return (
    <Image
      src="/brand/libereal-lockup-zh-dark.svg"
      alt="LIBEREAL logo"
      className={className}
      width={80}
      height={80}
      suppressHydrationWarning
    />
  );
}
