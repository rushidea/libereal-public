import { useEffect, useState } from 'react';

type AccountRecord<T> =
  | { status: 'loading' | 'error' | 'missing' }
  | { status: 'ready'; value: T };

export function useAccountRecord<T>(
  url: string,
  validate: (value: unknown) => value is T,
  detailId?: string,
) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<AccountRecord<T>>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
        let next: AccountRecord<T>;
        if (detailId && response.status === 404) {
          next = { status: 'missing' };
        } else if (!response.ok) {
          next = { status: 'error' };
        } else {
          const value: unknown = await response.json();
          next = validate(value) && (!detailId || (value as { id?: string }).id === detailId)
            ? { status: 'ready', value }
            : { status: 'error' };
        }
        if (!controller.signal.aborted) setResult(next);
      } catch {
        if (!controller.signal.aborted) setResult({ status: 'error' });
      }
    }

    void load();
    return () => controller.abort();
  }, [url, validate, detailId, revision]);

  function retry() {
    setResult({ status: 'loading' });
    setRevision((value) => value + 1);
  }

  function update(change: (value: T) => T) {
    setResult((current) => current.status === 'ready'
      ? { status: 'ready', value: change(current.value) }
      : current);
  }

  return { result, retry, update };
}
