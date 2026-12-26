'use client';

import { useState } from 'react';
import CDMarkerTable from '@/components/support/CDMarkerTable';
import SupportSearchBar from '@/components/support/SupportSearchBar';

export default function ResearchToolsCdMarkersClient() {
  const [searchQuery, setSearchQuery] = useState('');

  return (
    <div className="space-y-4">
      <SupportSearchBar
        activeTab="cd-markers"
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
      />
      <CDMarkerTable searchQuery={searchQuery} />
    </div>
  );
}
