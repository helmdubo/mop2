import { useState, type FormEvent } from 'react';
import { createCardType, listCardTypes, updateCardType } from '../api';
import { useAction, useLoad } from '../hooks';
import { t } from '../i18n';
import { CARD_KINDS, WORK_CLASSES, cardKindLabel, workClassLabel } from '../labels';
import type { CardKind, CardType, WorkClass } from '../types';
import { ArchiveButton, DrawerForm, EditableName, ErrorText, LoadState, Page, ShowArchived, Tag } from '../ui';

export function CardTypesScreen({ canEdit }: { canEdit: boolean }) {
  const types = useLoad(listCardTypes);
  const [adding, setAdding] = useState(false);
  return (
    <Page
      crumbs={[{ label: t('nav.group.dictionaries') }, { label: t('nav.cardTypes') }]}
      title={t('nav.cardTypes')}
      action={
        canEdit && (
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            {t('cardTypes.add')}
          </button>
        )
      }
    >
      {!canEdit && <p className="notice">{t('common.readOnly')}</p>}
      <LoadState data={types.data} error={types.error}>
        {(data) => <CardTypesTable canEdit={canEdit} types={data} reload={types.reload} />}
      </LoadState>
      {adding && (
        <AddCardTypeDrawer
          onCancel={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            types.reload();
          }}
        />
      )}
    </Page>
  );
}

type CardTypePatch = { name?: string; kind?: CardKind; work_class?: WorkClass; is_archived?: boolean };

function AddCardTypeDrawer({ onCancel, onDone }: { onCancel: () => void; onDone: () => void }) {
  const action = useAction();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CardKind>('stage');
  const [workClass, setWorkClass] = useState<WorkClass>('delivery');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => createCardType({ name: name.trim(), kind, work_class: workClass }))) onDone();
  }

  return (
    <DrawerForm
      title={t('cardTypes.newTitle')}
      submitLabel={t('common.add')}
      busy={action.busy}
      error={action.error}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <label>
        <span>{t('cardTypes.name')}</span>
        <input required autoFocus maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        <span>{t('cardTypes.kind')}</span>
        <KindSelect value={kind} onChange={setKind} />
      </label>
      <label>
        <span>{t('cardTypes.workClass')}</span>
        <WorkClassSelect value={workClass} onChange={setWorkClass} />
      </label>
      <p className="hint">{t('cardTypes.hint')}</p>
    </DrawerForm>
  );
}

function CardTypesTable({ canEdit, types, reload }: { canEdit: boolean; types: CardType[]; reload: () => void }) {
  const action = useAction();
  const [showArchived, setShowArchived] = useState(false);
  const rows = CARD_KINDS.flatMap((group) =>
    types.filter((type) => type.kind === group && (showArchived || !type.is_archived)),
  );

  async function save(id: string, patch: CardTypePatch): Promise<boolean> {
    const ok = await action.run(() => updateCardType(id, patch));
    if (ok) reload();
    return ok;
  }

  return (
    <>
      <div className="toolbar">
        <ShowArchived checked={showArchived} onChange={setShowArchived} />
      </div>
      <p className="hint">{t('cardTypes.hint')}</p>
      <ErrorText error={action.error} />
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>{t('cardTypes.name')}</th>
              <th>{t('cardTypes.kind')}</th>
              <th>{t('cardTypes.workClass')}</th>
              <th>{t('cardTypes.billable')}</th>
              {canEdit && <th />}
            </tr>
          </thead>
          <tbody>
            {rows.map((type) => (
              <tr key={type.id} className={type.is_archived ? 'dimmed' : undefined}>
                <td>
                  <EditableName
                    value={type.name}
                    canEdit={canEdit}
                    busy={action.busy}
                    maxLength={100}
                    onSave={(next) => save(type.id, { name: next })}
                  />
                  {type.is_archived && <Tag>{t('common.archived')}</Tag>}
                </td>
                <td>
                  {canEdit ? (
                    <KindSelect
                      value={type.kind}
                      disabled={action.busy}
                      onChange={(next) => void save(type.id, { kind: next })}
                    />
                  ) : (
                    cardKindLabel(type.kind)
                  )}
                </td>
                <td>
                  {canEdit ? (
                    <WorkClassSelect
                      value={type.work_class}
                      disabled={action.busy}
                      onChange={(next) => void save(type.id, { work_class: next })}
                    />
                  ) : (
                    workClassLabel(type.work_class)
                  )}
                </td>
                {/* Оплачиваемость выводит база из вида работы. */}
                <td>{type.is_billable ? t('common.yes') : t('common.no')}</td>
                {canEdit && (
                  <td className="actions">
                    <ArchiveButton
                      archived={type.is_archived}
                      busy={action.busy}
                      onToggle={(archived) => void save(type.id, { is_archived: archived })}
                    />
                  </td>
                )}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={canEdit ? 5 : 4} className="muted">
                  {t('cardTypes.empty')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function KindSelect({
  value,
  disabled,
  onChange,
}: {
  value: CardKind;
  disabled?: boolean;
  onChange: (value: CardKind) => void;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      aria-label={t('cardTypes.kind')}
      onChange={(event) => onChange(event.target.value as CardKind)}
    >
      {CARD_KINDS.map((item) => (
        <option key={item} value={item}>
          {cardKindLabel(item)}
        </option>
      ))}
    </select>
  );
}

function WorkClassSelect({
  value,
  disabled,
  onChange,
}: {
  value: WorkClass;
  disabled?: boolean;
  onChange: (value: WorkClass) => void;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      aria-label={t('cardTypes.workClass')}
      onChange={(event) => onChange(event.target.value as WorkClass)}
    >
      {WORK_CLASSES.map((item) => (
        <option key={item} value={item}>
          {workClassLabel(item)}
        </option>
      ))}
    </select>
  );
}
