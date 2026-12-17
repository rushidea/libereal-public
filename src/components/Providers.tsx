'use client';

import { SessionProvider as NextAuthSessionProvider } from 'next-auth/react';
import { ReactNode } from 'react';
import { CustomerNotificationsProvider } from '@/context/CustomerNotificationsContext';
import { PriceTraceProvider } from '@/components/price-trace/PriceTraceProvider';

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <NextAuthSessionProvider>
      <CustomerNotificationsProvider>
        <PriceTraceProvider>{children}</PriceTraceProvider>
      </CustomerNotificationsProvider>
    </NextAuthSessionProvider>
  );
}
