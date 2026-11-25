import { useState, type FormEvent } from 'react';
import { createStatus, listStatuses, updateStatus } from '../api';
import { useAction, useLoad } from '../hooks';
import { STATUS_CATEGORIES, STATUS_CATEGORY_LABEL } from '../labels';
import { moveUpdates, nextPosition } from '../order';
import type { Status, StatusCategory } from '../types';
import { ArchiveButton, EditableName, ErrorText, LoadState, MoveButtons, ShowArchived } from '../ui';

export function StatusesSection({ canEdit }: { canEdit: boolean }) {
  const statuses = useLoad(listStatuses);
  return (
    <LoadState data={statuses.data} error={statuses.error}>
      {(data) => <StatusesList canEdit={canEdit} statuses={data} reload={statuses.reload} />}
    </LoadState>
  );
}

function StatusesList({ canEdit, statuses, reload }: { canEdit: boolean; statuses: Status[]; reload: () => void }) {
  const action = useAction();
  const [showArchived, setShowArchived] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<StatusCategory>('queue');

  async function add(event: FormEvent) {
    event.preventDefault();
    const ok = await action.run(() =>
      createStatus({ name: name.trim(), category, position: nextPosition(statuses) }),
    );
    if (ok) {
      setName('');
      reload();
    }
  }

  async function save(id: string, patch: { name?: string; is_archived?: boolean }): Promise<boolean> {
    const ok = await action.run(() => updateStatus(id, patch));
    if (ok) reload();
    return ok;
  }

  async function move(list: Status[], index: number, delta: -1 | 1) {
    const updates = moveUpdates(list, index, delta);
    await action.run(async () => {
      for (const update of updates) await updateStatus(update.item.id, { position: update.position });
    });
    reload();
  }

  return (
    <>
      <div className="section-head">
        <h3>Статусы</h3>
        <ShowArchived checked={showArchived} onChange={setShowArchived} />
      </div>
      <p className="hint">
        Статусы — столбцы доски. Каждый относится к одной из четырёх категорий; категорию существующего статуса
        изменить нельзя.
      </p>
      {canEdit && (
        <form className="inline-form add-row" onSubmit={add}>
          <input
            required
            maxLength={100}
            placeholder="Название статуса"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value as StatusCategory)}
            aria-label="Категория"
          >
            {STATUS_CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {STATUS_CATEGORY_LABEL[item]}
              </option>
            ))}
          </select>
          <button type="submit" disabled={action.busy}>
            Добавить статус
          </button>
        </form>
      )}
      <ErrorText error={action.error} />
      <div className="columns">
        {STATUS_CATEGORIES.map((item) => {
          const list = statuses.filter((status) => status.category === item && (showArchived || !status.is_archived));
          return (
            <div className="card" key={item}>
              <h4>{STATUS_CATEGORY_LABEL[item]}</h4>
              {list.length === 0 && <p className="muted">Нет статусов.</p>}
              <ul className="rows">
                {list.map((status, index) => (
                  <li key={status.id} className={status.is_archived ? 'dimmed' : undefined}>
                    <EditableName
                      value={status.name}
                      canEdit={canEdit}
                      busy={action.busy}
                      maxLength={100}
                      onSave={(next) => save(status.id, { name: next })}
                    />
                    {status.is_archived && <span className="badge muted-badge">в архиве</span>}
                    {canEdit && (
                      <span className="row-actions">
                        <MoveButtons
                          index={index}
                          count={list.length}
                          busy={action.busy}
                          onMove={(delta) => void move(list, index, delta)}
                        />
                        <ArchiveButton
                          archived={status.is_archived}
                          busy={action.busy}
                          onToggle={(archived) => void save(status.id, { is_archived: archived })}
                        />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </>
  );
}
