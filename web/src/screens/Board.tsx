// Доска: столбцы — статусы по категориям, строки — темы проекта, плитка — карточка.
// Только для просмотра: перетаскивания нет, щелчок открывает панель карточки.
import { boardGroups, boardRows, boardTiles, indexById, tileLabel, tileOrder, type WorkFilters } from '../cards';
import { t, tPlural } from '../i18n';
import { statusCategoryLabel } from '../labels';
import type { Card, Lane } from '../types';
import { Tag } from '../ui';
import { personName, type WorkData } from './workData';

export function BoardView({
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
  const cardsById = indexById(cards);
  const typesById = indexById(data.cardTypes);
  const label = (card: Card) => tileLabel(card, cardsById, typesById);
  const tiles = boardTiles(cards, filters);
  const groups = boardGroups(data.statuses, tiles);
  const rows = boardRows(lanes, tiles, groups, tileOrder(cardsById, typesById, data.pipelineStages), filters.laneId);
  const columns = groups.flatMap((group) => group.statuses);
  const template = { gridTemplateColumns: `repeat(${columns.length}, minmax(176px, 1fr))` };
  const countIn = (statusId: string) => rows.reduce((sum, row) => sum + (row.cells.get(statusId)?.length ?? 0), 0);

  if (rows.length === 0) return <p className="muted">{t('work.noLanes')}</p>;

  return (
    <div className="board-scroll">
      <div className="board">
        <div className="board-head board-grid" style={template}>
          {groups.map((group) => (
            <div key={group.category} className="board-category cap" style={{ gridColumn: `span ${group.statuses.length}` }}>
              {statusCategoryLabel(group.category)}
            </div>
          ))}
          {columns.map((status) => (
            <div key={status.id} className="board-status">
              <span>{status.name}</span>
              <span className="muted">{countIn(status.id)}</span>
            </div>
          ))}
        </div>
        {rows.map((row) => (
          <section key={row.lane.id} className="board-lane" aria-label={row.lane.name}>
            <div className="board-lane-head cap">
              <span className="board-lane-name">{row.lane.name}</span>
              <span>{tPlural('work.cards', row.count)}</span>
              {row.lane.is_archived && <Tag>{t('common.archived')}</Tag>}
            </div>
            <div className="board-grid" style={template}>
              {columns.map((status) => (
                <div key={status.id} className="board-cell">
                  {(row.cells.get(status.id) ?? []).map((card) => (
                    <Tile key={card.id} card={card} data={data} label={label(card)} onOpen={onOpen} />
                  ))}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function Tile({
  card,
  data,
  label,
  onOpen,
}: {
  card: Card;
  data: WorkData;
  label: { title: string; badge: string };
  onOpen: (id: string) => void;
}) {
  const archived = card.is_on_board === false;
  return (
    <button type="button" className={archived ? 'tile dimmed' : 'tile'} onClick={() => onOpen(card.id)}>
      <span className="tile-top">
        <span className="tile-title">{label.title}</span>
        {label.badge && <span className="badge">{label.badge}</span>}
      </span>
      <span className="tile-person">{personName(data, card.assignee_id)}</span>
      {(card.is_on_hold || archived) && (
        <span className="tile-tags">
          {card.is_on_hold && <Tag tone="warn">{t('card.onHold')}</Tag>}
          {archived && <Tag>{t('common.archived')}</Tag>}
        </span>
      )}
    </button>
  );
}
