import HomeClient from './HomeClient';

function getHomeSnapshotTimestamp(): number {
  return Date.now();
}

export default function HomePage() {
  return <HomeClient initialNowMs={getHomeSnapshotTimestamp()} />;
}
