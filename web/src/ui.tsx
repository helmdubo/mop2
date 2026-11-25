// Мелкие общие элементы интерфейса.
import { useState, type FormEvent, type ReactNode } from 'react';
import { environment } from './config';

export function TestBanner() {
  if (environment.name !== 'test') return null;
  return <div className="test-banner">Тестовая база: выдуманные данные</div>;
}

export function ErrorText({ error }: { error: string | null | undefined }) {
  if (!error) return null;
  return (
    <p className="error" role="alert">
      {error}
    </p>
  );
}

export function Loading() {
  return <p className="muted">Загрузка…</p>;
}

// Показ загрузки и ошибки загрузки; дети отрисовываются, когда данные пришли.
export function LoadState<T>({
  data,
  error,
  children,
}: {
  data: T | undefined;
  error: string | null;
  children: (data: T) => ReactNode;
}) {
  return (
    <>
      <ErrorText error={error} />
      {data === undefined ? error ? null : <Loading /> : children(data)}
    </>
  );
}

// Название с кнопкой «Переименовать»: по нажатию превращается в поле ввода.
export function EditableName({
  value,
  canEdit,
  busy,
  onSave,
  maxLength = 200,
}: {
  value: string;
  canEdit: boolean;
  busy: boolean;
  onSave: (name: string) => Promise<boolean>;
  maxLength?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  if (draft === null) {
    return (
      <span className="name-cell">
        <span>{value}</span>
        {canEdit && (
          <button type="button" className="link" disabled={busy} onClick={() => setDraft(value)}>
            Переименовать
          </button>
        )}
      </span>
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (draft === null) return;
    const name = draft.trim();
    if (name === value) {
      setDraft(null);
      return;
    }
    if (await onSave(name)) setDraft(null);
  }

  return (
    <form className="inline-form" onSubmit={submit}>
      <input
        value={draft}
        maxLength={maxLength}
        required
        autoFocus
        onChange={(event) => setDraft(event.target.value)}
        aria-label="Новое название"
      />
      <button type="submit" disabled={busy}>
        Сохранить
      </button>
      <button type="button" className="secondary" disabled={busy} onClick={() => setDraft(null)}>
        Отмена
      </button>
    </form>
  );
}

// Кнопки «выше» / «ниже» для порядка строк.
export function MoveButtons({
  index,
  count,
  busy,
  onMove,
}: {
  index: number;
  count: number;
  busy: boolean;
  onMove: (delta: -1 | 1) => void;
}) {
  return (
    <span className="move-buttons">
      <button
        type="button"
        className="secondary small"
        title="Выше"
        aria-label="Выше"
        disabled={busy || index === 0}
        onClick={() => onMove(-1)}
      >
        ↑
      </button>
      <button
        type="button"
        className="secondary small"
        title="Ниже"
        aria-label="Ниже"
        disabled={busy || index >= count - 1}
        onClick={() => onMove(1)}
      >
        ↓
      </button>
    </span>
  );
}

export function ArchiveButton({
  archived,
  busy,
  onToggle,
}: {
  archived: boolean;
  busy: boolean;
  onToggle: (archived: boolean) => void;
}) {
  return (
    <button type="button" className="secondary small" disabled={busy} onClick={() => onToggle(!archived)}>
      {archived ? 'Из архива' : 'В архив'}
    </button>
  );
}

export function ShowArchived({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="checkbox">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      Показать архив
    </label>
  );
}
