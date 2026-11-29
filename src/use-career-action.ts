import { useCallback, useEffect, useRef, useState } from 'react';
import { messageFrom } from './ui';

export function useCareerAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = useRef<AbortController>(null);

  useEffect(() => () => {
    const request = current.current;
    current.current = null;
    request?.abort();
  }, []);

  const run = useCallback(async (action: (signal: AbortSignal) => Promise<void>) => {
    if (current.current) return;
    const request = new AbortController();
    current.current = request;
    const timer = setTimeout(() => request.abort(), 120000);
    setBusy(true);
    setError('');
    try { await action(request.signal); }
    catch (error) {
      if (current.current === request) setError(request.signal.aborted ? 'The request timed out. Try again.' : messageFrom(error));
    } finally {
      clearTimeout(timer);
      if (current.current === request) { current.current = null; setBusy(false); }
    }
  }, []);

  return { run, busy, error };
}
