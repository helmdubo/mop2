import { useState, type FormEvent } from 'react';
import { createCell, listAssignments, listCells, listPersons, updateCell } from '../api';
import { useAction, useLoad } from '../hooks';
import type { StaffMe } from '../types';
import { ArchiveButton, EditableName, ErrorText, LoadState, ShowArchived } from '../ui';

async function loadCells() {
  const [cells, assignments, persons] = await Promise.all([listCells(), listAssignments(), listPersons()]);
  return { cells, assignments, persons };
}

type CellsData = Awaited<ReturnType<typeof loadCells>>;

export function CellsScreen({ me }: { me: StaffMe }) {
  const cells = useLoad(loadCells);
  return (
    <LoadState data={cells.data} error={cells.error}>
      {(data) => <CellsList me={me} data={data} reload={cells.reload} />}
    </LoadState>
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
    <section>
      <div className="section-head">
        <h2>Ячейки</h2>
        <ShowArchived checked={showArchived} onChange={setShowArchived} />
      </div>
      {canEdit && (
        <form className="inline-form add-row" onSubmit={add}>
          <input
            required
            maxLength={100}
            placeholder="Название новой ячейки"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
          />
          <button type="submit" disabled={action.busy}>
            Добавить ячейку
          </button>
        </form>
      )}
      <ErrorText error={action.error} />
      <table className="table">
        <thead>
          <tr>
            <th>Ячейка</th>
            <th>Лид</th>
            <th>Участников</th>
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
                  {cell.is_archived && <span className="badge muted-badge">в архиве</span>}
                </td>
                <td>{lead ? personName(lead.person_id) : <span className="muted">нет</span>}</td>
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
                Ячеек нет.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="hint">Участники — все, у кого сегодня действует роль в ячейке, включая лида.</p>
    </section>
  );
}
