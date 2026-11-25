import { useState, type FormEvent } from 'react';
import { createCardType, listCardTypes, updateCardType } from '../api';
import { useAction, useLoad } from '../hooks';
import { CARD_KINDS, CARD_KIND_LABEL, WORK_CLASSES, WORK_CLASS_LABEL } from '../labels';
import type { CardKind, CardType, WorkClass } from '../types';
import { ArchiveButton, EditableName, ErrorText, LoadState, ShowArchived } from '../ui';

export function CardTypesSection({ canEdit }: { canEdit: boolean }) {
  const types = useLoad(listCardTypes);
  return (
    <LoadState data={types.data} error={types.error}>
      {(data) => <CardTypesTable canEdit={canEdit} types={data} reload={types.reload} />}
    </LoadState>
  );
}

type CardTypePatch = { name?: string; kind?: CardKind; work_class?: WorkClass; is_archived?: boolean };

function CardTypesTable({ canEdit, types, reload }: { canEdit: boolean; types: CardType[]; reload: () => void }) {
  const action = useAction();
  const [showArchived, setShowArchived] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CardKind>('stage');
  const [workClass, setWorkClass] = useState<WorkClass>('delivery');

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => createCardType({ name: name.trim(), kind, work_class: workClass }))) {
      setName('');
      reload();
    }
  }

  async function save(id: string, patch: CardTypePatch): Promise<boolean> {
    const ok = await action.run(() => updateCardType(id, patch));
    if (ok) reload();
    return ok;
  }

  return (
    <>
      <div className="section-head">
        <h3>Типы карточек</h3>
        <ShowArchived checked={showArchived} onChange={setShowArchived} />
      </div>
      <p className="hint">
        Вид работы решает, кто платит за часы: Delivery оплачивает клиент, накладные проекта и внутренняя работа
        студии клиенту не выставляются.
      </p>
      {canEdit && (
        <form className="inline-form add-row" onSubmit={add}>
          <input
            required
            maxLength={100}
            placeholder="Название типа"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <KindSelect value={kind} onChange={setKind} />
          <WorkClassSelect value={workClass} onChange={setWorkClass} />
          <button type="submit" disabled={action.busy}>
            Добавить тип
          </button>
        </form>
      )}
      <ErrorText error={action.error} />
      <table className="table">
        <thead>
          <tr>
            <th>Название</th>
            <th>Вид</th>
            <th>Вид работы</th>
            <th>Оплачивает клиент</th>
            {canEdit && <th />}
          </tr>
        </thead>
        <tbody>
          {CARD_KINDS.flatMap((group) =>
            types
              .filter((type) => type.kind === group && (showArchived || !type.is_archived))
              .map((type) => (
                <tr key={type.id} className={type.is_archived ? 'dimmed' : undefined}>
                  <td>
                    <EditableName
                      value={type.name}
                      canEdit={canEdit}
                      busy={action.busy}
                      maxLength={100}
                      onSave={(next) => save(type.id, { name: next })}
                    />
                    {type.is_archived && <span className="badge muted-badge">в архиве</span>}
                  </td>
                  <td>
                    {canEdit ? (
                      <KindSelect
                        value={type.kind}
                        disabled={action.busy}
                        onChange={(next) => void save(type.id, { kind: next })}
                      />
                    ) : (
                      CARD_KIND_LABEL[type.kind]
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
                      WORK_CLASS_LABEL[type.work_class]
                    )}
                  </td>
                  {/* Оплачиваемость выводит база из вида работы. */}
                  <td>{type.is_billable ? 'Да' : 'Нет'}</td>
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
              )),
          )}
        </tbody>
      </table>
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
      aria-label="Вид"
      onChange={(event) => onChange(event.target.value as CardKind)}
    >
      {CARD_KINDS.map((item) => (
        <option key={item} value={item}>
          {CARD_KIND_LABEL[item]}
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
      aria-label="Вид работы"
      onChange={(event) => onChange(event.target.value as WorkClass)}
    >
      {WORK_CLASSES.map((item) => (
        <option key={item} value={item}>
          {WORK_CLASS_LABEL[item]}
        </option>
      ))}
    </select>
  );
}
