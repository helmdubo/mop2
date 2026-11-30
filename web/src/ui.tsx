// Мелкие общие элементы интерфейса: страница, блок, боковая панель, метки, кнопки строк.
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { environment } from './config';
import { t } from './i18n';

export function TestBanner() {
  if (environment.name !== 'test') return null;
  return <div className="test-banner">{t('banner.test')}</div>;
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
  return <p className="muted">{t('common.loading')}</p>;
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

export type Crumb = { label: string; href?: string };

// Страница: путь мелкой строкой, заголовок, справа — главная кнопка.
export function Page({
  crumbs,
  title,
  tag,
  action,
  children,
}: {
  crumbs: Crumb[];
  title: string;
  tag?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="page">
      <nav className="crumbs cap" aria-label={t('nav.breadcrumbs')}>
        {crumbs.map((crumb, index) => (
          <span key={`${index}:${crumb.label}`}>
            {index > 0 && <span className="crumb-sep"> / </span>}
            {crumb.href ? <a href={crumb.href}>{crumb.label}</a> : crumb.label}
          </span>
        ))}
      </nav>
      <div className="page-head">
        <h1>{title}</h1>
        {tag}
        <span className="page-head-fill" />
        {action}
      </div>
      {children}
    </section>
  );
}

// Блок страницы с заголовком и кнопками справа.
export function Block({
  title,
  actions,
  className,
  children,
}: {
  title: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={className ? `block ${className}` : 'block'}>
      <div className="block-head">
        <h2>{title}</h2>
        {actions && <div className="block-actions">{actions}</div>}
      </div>
      <div className="block-body">{children}</div>
    </section>
  );
}

// Прямоугольная метка: состояние, статус, вид.
export function Tag({ tone = 'neutral', children }: { tone?: 'ok' | 'warn' | 'neutral' | 'accent'; children: ReactNode }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

// Боковая панель справа для форм. Закрывается крестиком, Esc и кнопкой отмены в форме.
// Пока идёт сохранение (busy), закрыть панель нельзя: иначе отказ базы никто не увидит,
// а принятое изменение будет выглядеть отменённым.
export function Drawer({
  title,
  onClose,
  busy = false,
  wide = false,
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  // Широкая панель — для карточки, где много разделов.
  wide?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  return (
    <div className="drawer-layer">
      <div className="drawer-backdrop" aria-hidden="true" />
      <aside className={wide ? 'drawer wide' : 'drawer'} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="drawer-head">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="ghost"
            aria-label={t('common.close')}
            title={t('common.close')}
            disabled={busy}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        {children}
      </aside>
    </div>
  );
}

// Форма в боковой панели: поля, ошибка базы внутри панели, внизу «сохранить» и «отмена».
export function DrawerForm({
  title,
  submitLabel,
  busy,
  error,
  onSubmit,
  onCancel,
  submitDisabled,
  children,
}: {
  title: string;
  submitLabel: string;
  busy: boolean;
  error: string | null;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
  submitDisabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Drawer title={title} onClose={onCancel} busy={busy}>
      <form className="drawer-form" onSubmit={onSubmit}>
        <div className="drawer-body">
          {children}
          <ErrorText error={error} />
        </div>
        <div className="drawer-actions">
          <button type="submit" className="primary" disabled={busy || submitDisabled}>
            {submitLabel}
          </button>
          <button type="button" disabled={busy} onClick={onCancel}>
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </Drawer>
  );
}

// Название с кнопкой «Rename»: по нажатию превращается в поле ввода.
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
            {t('common.rename')}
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
        aria-label={t('common.newName')}
      />
      <button type="submit" className="small" disabled={busy}>
        {t('common.save')}
      </button>
      <button type="button" className="small" disabled={busy} onClick={() => setDraft(null)}>
        {t('common.cancel')}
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
        className="small"
        title={t('common.moveUp')}
        aria-label={t('common.moveUp')}
        disabled={busy || index === 0}
        onClick={() => onMove(-1)}
      >
        ↑
      </button>
      <button
        type="button"
        className="small"
        title={t('common.moveDown')}
        aria-label={t('common.moveDown')}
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
    <button type="button" className="small" disabled={busy} onClick={() => onToggle(!archived)}>
      {archived ? t('common.unarchive') : t('common.archive')}
    </button>
  );
}

export function ShowArchived({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="checkbox">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {t('common.showArchived')}
    </label>
  );
}

// Подпись «(необязательно)» к полю.
export function optional(label: string): string {
  return t('common.optional', { label });
}
