import { useState, type FormEvent } from 'react';
import { createCell, listAssignments, listCells, listPersons, updateCell } from '../api';
import { useAction, useLoad } from '../hooks';
import { t } from '../i18n';
import type { StaffMe } from '../types';
import { ArchiveButton, EditableName, ErrorText, LoadState, Page, ShowArchived, Tag } from '../ui';

async function loadCells() {
  const [cells, assignments, persons] = await Promise.all([listCells(), listAssignments(), listPersons()]);
  return { cells, assignments, persons };
}

type CellsData = Awaited<ReturnType<typeof loadCells>>;

export function CellsScreen({ me }: { me: StaffMe }) {
  const cells = useLoad(loadCells);
  return (
    <Page crumbs={[{ label: t('nav.group.team') }, { label: t('nav.cells') }]} title={t('nav.cells')}>
      <LoadState data={cells.data} error={cells.error}>
        {(data) => <CellsList me={me} data={data} reload={cells.reload} />}
      </LoadState>
    </Page>
  );
}

function CellsList({ me, data, reload }: { me: StaffMe; data: CellsData; reload: () => void }) {
  const action = useAction();
  const [showArchived, setShowArchived] = useState(false);
  const [newName, setNewName] = useState('');
  const canEdit = me.is_founder;
  const cells = data.cells.filter((cell) => showArchived || !cell.is_archived);

  function personName(id: string): string {
    return data.persons.find((person) => person.id === id)?.display_name ?? '';
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => createCell(newName.trim()))) {
      setNewName('');
      reload();
    }
  }

  async function save(id: string, patch: { name?: string; is_archived?: boolean }): Promise<boolean> {
    const ok = await action.run(() => updateCell(id, patch));
    if (ok) reload();
    return ok;
  }

  return (
    <>
      <div className="toolbar">
        {/* Добавление одним полем — строкой на странице. */}
        {canEdit && (
          <form className="inline-form add-row" onSubmit={add}>
            <input
              required
              maxLength={100}
              placeholder={t('cells.newName')}
              aria-label={t('cells.newName')}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
            />
            <button type="submit" className="primary" disabled={action.busy}>
              {t('cells.add')}
            </button>
          </form>
        )}
        <ShowArchived checked={showArchived} onChange={setShowArchived} />
      </div>
      <ErrorText error={action.error} />
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>{t('cells.col.name')}</th>
              <th>{t('cells.col.lead')}</th>
              <th>{t('cells.col.members')}</th>
              {canEdit && <th />}
            </tr>
          </thead>
          <tbody>
            {cells.map((cell) => {
              // Действующие роли в ячейке: состояние «действует» считает база.
              const active = data.assignments.filter((item) => item.cell_id === cell.id && item.state === 'active');
              const lead = active.find((item) => item.role_key === 'cell_lead');
              const members = new Set(active.map((item) => item.person_id)).size;
              return (
                <tr key={cell.id} className={cell.is_archived ? 'dimmed' : undefined}>
                  <td>
                    <EditableName
                      value={cell.name}
                      canEdit={canEdit}
                      busy={action.busy}
                      maxLength={100}
                      onSave={(name) => save(cell.id, { name })}
                    />
                    {cell.is_archived && <Tag>{t('common.archived')}</Tag>}
                  </td>
                  <td>{lead ? personName(lead.person_id) : <span className="muted">{t('cells.noLead')}</span>}</td>
                  <td>{members}</td>
                  {canEdit && (
                    <td className="actions">
                      <ArchiveButton
                        archived={cell.is_archived}
                        busy={action.busy}
                        onToggle={(archived) => void save(cell.id, { is_archived: archived })}
                      />
                    </td>
                  )}
                </tr>
              );
            })}
            {cells.length === 0 && (
              <tr>
                <td colSpan={canEdit ? 4 : 3} className="muted">
                  {t('cells.empty')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="hint">{t('cells.hint')}</p>
    </>
  );
}
