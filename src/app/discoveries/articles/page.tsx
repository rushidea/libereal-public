import { permanentRedirect } from 'next/navigation';

export default function LegacyDiscoveriesArticlesPage() {
  permanentRedirect('/academic-support/articles');
}
