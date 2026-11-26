import { useState, type FormEvent } from 'react';
import { createStatus, listStatuses, updateStatus } from '../api';
import { useAction, useLoad } from '../hooks';
import { t } from '../i18n';
import { STATUS_CATEGORIES, statusCategoryLabel } from '../labels';
import { moveUpdates, nextPosition } from '../order';
import type { Status, StatusCategory } from '../types';
import {
  ArchiveButton,
  Block,
  DrawerForm,
  EditableName,
  ErrorText,
  LoadState,
  MoveButtons,
  Page,
  ShowArchived,
  Tag,
} from '../ui';

export function StatusesScreen({ canEdit }: { canEdit: boolean }) {
  const statuses = useLoad(listStatuses);
  const [adding, setAdding] = useState(false);
  return (
    <Page
      crumbs={[{ label: t('nav.group.dictionaries') }, { label: t('nav.statuses') }]}
      title={t('nav.statuses')}
      action={
        canEdit && (
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            {t('statuses.add')}
          </button>
        )
      }
    >
      {!canEdit && <p className="notice">{t('common.readOnly')}</p>}
      <LoadState data={statuses.data} error={statuses.error}>
        {(data) => (
          <>
            <StatusesList canEdit={canEdit} statuses={data} reload={statuses.reload} />
            {adding && (
              <AddStatusDrawer
                statuses={data}
                onCancel={() => setAdding(false)}
                onDone={() => {
                  setAdding(false);
                  statuses.reload();
                }}
              />
            )}
          </>
        )}
      </LoadState>
    </Page>
  );
}

function AddStatusDrawer({
  statuses,
  onCancel,
  onDone,
}: {
  statuses: Status[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const action = useAction();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<StatusCategory>('queue');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await action.run(() =>
      createStatus({ name: name.trim(), category, position: nextPosition(statuses) }),
    );
    if (ok) onDone();
  }

  return (
    <DrawerForm
      title={t('statuses.newTitle')}
      submitLabel={t('common.add')}
      busy={action.busy}
      error={action.error}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <label>
        <span>{t('statuses.name')}</span>
        <input required autoFocus maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        <span>{t('statuses.category')}</span>
        <select value={category} onChange={(event) => setCategory(event.target.value as StatusCategory)}>
          {STATUS_CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {statusCategoryLabel(item)}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">{t('statuses.hint')}</p>
    </DrawerForm>
  );
}

function StatusesList({ canEdit, statuses, reload }: { canEdit: boolean; statuses: Status[]; reload: () => void }) {
  const action = useAction();
  const [showArchived, setShowArchived] = useState(false);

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
      <div className="toolbar">
        <ShowArchived checked={showArchived} onChange={setShowArchived} />
      </div>
      <p className="hint">{t('statuses.hint')}</p>
      <ErrorText error={action.error} />
      {STATUS_CATEGORIES.map((item) => {
        const list = statuses.filter((status) => status.category === item && (showArchived || !status.is_archived));
        return (
          <Block key={item} title={<Tag tone="accent">{statusCategoryLabel(item)}</Tag>}>
            {list.length === 0 ? (
              <p className="muted">{t('statuses.empty')}</p>
            ) : (
              <table className="table">
                <tbody>
                  {list.map((status, index) => (
                    <tr key={status.id} className={status.is_archived ? 'dimmed' : undefined}>
                      <td>
                        <EditableName
                          value={status.name}
                          canEdit={canEdit}
                          busy={action.busy}
                          maxLength={100}
                          onSave={(next) => save(status.id, { name: next })}
                        />
                        {status.is_archived && <Tag>{t('common.archived')}</Tag>}
                      </td>
                      {canEdit && (
                        <td className="actions">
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
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Block>
        );
      })}
    </>
  );
}
