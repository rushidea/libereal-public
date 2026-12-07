import Link from 'next/link';
import { HUB_DOMAINS, type HubConfig } from '@/lib/unified-promotion-hub-types';
import styles from './promotion-hub.module.css';

export function PromotionHubFlagship({ hub }: { hub: HubConfig }) {
  return <section className={styles.flagship} aria-labelledby="promotion-hub-flagship">
    <div>
      <h2 id="promotion-hub-flagship"><Link href={hub.href}>{hub.title}</Link></h2>
      {hub.description && <p>{hub.description}</p>}
    </div>
    <div>
      <form className={styles.searchbar} action={hub.href}>
        <label htmlFor="promotion-hub-flagship-search" className={styles.srOnly}>搜索货号或品名</label>
        <input id="promotion-hub-flagship-search" name="q" minLength={2} placeholder="搜索货号或品名" required />
        <button type="submit" className={styles.primary}>搜索活动</button>
      </form>
      <nav className={styles.filters} aria-label="按实验领域进入活动专区">
        {Object.entries(HUB_DOMAINS).map(([domain, name]) =>
          <Link className={styles.chip} key={domain} href={{ pathname: hub.href, query: { domain } }}>{name}</Link>)}
      </nav>
    </div>
  </section>;
}
