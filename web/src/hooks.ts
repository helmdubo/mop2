import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { errorText } from './errors';

export type Loaded<T> = {
  data: T | undefined;
  error: string | null;
  reload: () => void;
};

// Загрузка данных экрана. load должна быть функцией уровня модуля (не меняется между отрисовками).
// При перезагрузке прежние данные остаются на экране, пока не придут новые.
export function useLoad<T>(load: () => Promise<T>): Loaded<T> {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{ data: T | undefined; error: string | null }>({
    data: undefined,
    error: null,
  });

  useEffect(() => {
    let active = true;
    load().then(
      (data) => {
        if (active) setState({ data, error: null });
      },
      (error: unknown) => {
        if (active) setState((previous) => ({ data: previous.data, error: errorText(error) }));
      },
    );
    return () => {
      active = false;
    };
  }, [load, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: state.data, error: state.error, reload };
}

export type Action = {
  busy: boolean;
  error: string | null;
  // Выполняет действие; true — получилось, false — ошибка уже показана в error.
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  clear: () => void;
};

// Изменение данных: занятость кнопок и текст ошибки.
export function useAction(): Action {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (caught) {
      setError(errorText(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const clear = useCallback(() => setError(null), []);
  return { busy, error, run, clear };
}

function subscribeToHash(callback: () => void): () => void {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

function readHash(): string {
  return window.location.hash;
}

// Адрес вкладки в части после «#»: '#people/<id>' → ['people', '<id>'].
export function useHashPath(): string[] {
  const hash = useSyncExternalStore(subscribeToHash, readHash);
  return hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
}

export function navigate(...parts: string[]): void {
  window.location.hash = parts.map(encodeURIComponent).join('/');
}
