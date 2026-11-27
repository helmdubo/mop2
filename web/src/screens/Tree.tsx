// Дерево: проект → тема → таблица «объект × стадия». Строка — карточка верхнего уровня (объект,
// стадия без оболочки, задача), столбец — стадия пайплайна; в ячейке статус и ответственный.
import { ANY, indexById, laneTable, shownStatusId, type WorkFilters } from '../cards';
import { t } from '../i18n';
import { cardKindLabel } from '../labels';
import type { Card, Lane } from '../types';
import { Block, Tag } from '../ui';
import { personName, statusName, type WorkData } from './workData';

export function TreeView({
  data,
  lanes,
  cards,
  filters,
  onOpen,
}: {
  data: WorkData;
  lanes: Lane[];
  cards: Card[];
  filters: WorkFilters;
  onOpen: (id: string) => void;
}) {
  const shownLanes = [...lanes]
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
    .filter((lane) => filters.laneId === ANY || lane.id === filters.laneId);

  if (shownLanes.length === 0) return <p className="muted">{t('work.noLanes')}</p>;

  return (
    <>
      {shownLanes.map((lane) => (
        <LaneBlock key={lane.id} lane={lane} data={data} cards={cards} filters={filters} onOpen={onOpen} />
      ))}
    </>
  );
}

function LaneBlock({
  lane,
  data,
  cards,
  filters,
  onOpen,
}: {
  lane: Lane;
  data: WorkData;
  cards: Card[];
  filters: WorkFilters;
  onOpen: (id: string) => void;
}) {
  const table = laneTable(cards, lane.id, data.cardTypes, data.pipelineStages, filters);
  const typesById = indexById(data.cardTypes);
  if (lane.is_archived && table.rows.length === 0) return null;

  return (
    <Block
      className={lane.is_archived ? 'is-archived' : undefined}
      title={
        <>
          {lane.name}
          {lane.is_archived && <Tag>{t('common.archived')}</Tag>}
        </>
      }
    >
      {table.rows.length === 0 ? (
        <p className="muted">{t('work.laneEmpty')}</p>
      ) : (
        <div className="table-scroll">
          <table className="table tree-table">
            <thead>
              <tr>
                <th>{t('work.col.card')}</th>
                <th>{t('work.col.status')}</th>
                {table.columns.map((column) => (
                  <th key={column.cardTypeId} className="stage-col">
                    {column.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => {
                const kind = typesById.get(row.card.card_type_id)?.kind;
                const dimmed = row.card.is_on_board === false;
                return (
                  <tr key={row.card.id} className={dimmed ? 'dimmed' : undefined}>
                    <td>
                      <button type="button" className="link tree-name" onClick={() => onOpen(row.card.id)}>
                        {row.card.name}
                      </button>
                      {kind && kind !== 'object' && <Tag>{cardKindLabel(kind)}</Tag>}
                    </td>
                    <td>
                      <CellText card={row.card} data={data} />
                    </td>
                    {table.columns.map((column) => (
                      <td key={column.cardTypeId}>
                        {(row.stages.get(column.cardTypeId) ?? []).map((stage) => (
                          <button
                            key={stage.id}
                            type="button"
                            className={stage.is_on_board === false ? 'tree-cell dimmed' : 'tree-cell'}
                            onClick={() => onOpen(stage.id)}
                          >
                            <CellText card={stage} data={data} />
                          </button>
                        ))}
                        {!row.stages.has(column.cardTypeId) && <span className="muted">{t('common.dash')}</span>}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Block>
  );
}

// Статус и ответственный карточки; метки «On hold» и «Archived».
function CellText({ card, data }: { card: Card; data: WorkData }) {
  return (
    <span className="tree-status">
      <span>{statusName(data, shownStatusId(card))}</span>
      <span className="muted">{personName(data, card.assignee_id)}</span>
      {card.is_on_hold && <Tag tone="warn">{t('card.onHold')}</Tag>}
      {card.is_archived && <Tag>{t('common.archived')}</Tag>}
    </span>
  );
}
