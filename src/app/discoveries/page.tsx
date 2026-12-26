import { permanentRedirect } from 'next/navigation';
import { DISCOVERY_JOURNALS, type DiscoveryJournalId } from '@/data/discoveries';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isDiscoveryJournalId(value: string | undefined): value is DiscoveryJournalId {
  return DISCOVERY_JOURNALS.some((journal) => journal.id === value);
}

export default async function LegacyDiscoveriesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; journal?: string | string[] }>;
}) {
  const params = await searchParams;
  const tab = firstParam(params.tab);
  const journal = firstParam(params.journal);

  if (tab === 'journals') {
    permanentRedirect(
      isDiscoveryJournalId(journal)
        ? `/academic-support/journals?journal=${journal}`
        : '/academic-support/journals',
    );
  }

  permanentRedirect('/academic-support/articles');
}
