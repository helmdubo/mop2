// Доска: столбцы — статусы по категориям, строки — темы проекта, плитка — карточка. Видны все
// карточки: объект со стадиями — такая же плитка в столбце выведенного базой статуса (бриф
// редакции 172). Щелчок по плитке открывает панель карточки. Плитку перетаскивают мышью в другой
// столбец своей темы (бриф редакции 175): это вызов card_move, база сама решает, какое это действие,
// и отвечает отказом с кодом. Куда можно бросить, подсказывает moveTargets() по праву человека;
// после принятого переноса доска перечитывает карточки, сама ничего не пересчитывает.
import { useState, type DragEvent, type KeyboardEvent } from 'react';
import {
  boardGroups,
  boardRows,
  boardTiles,
  columnCount,
  indexById,
  moveTargets,
  stageCount,
  tileLabel,
  tileOrder,
  type MoveBlock,
  type StageCount,
  type WorkFilters,
} from '../cards';
import { moveCard } from '../cardsApi';
import { errorText } from '../errors';
import { t, tPlural } from '../i18n';
import { statusCategoryLabel } from '../labels';
import type { Card, Lane, StaffMe } from '../types';
import { Tag } from '../ui';
import { personName, type WorkData } from './workData';

// Взятая плитка: её тема и столбцы, куда её можно бросить. В dragover данные из dataTransfer
// браузер не отдаёт, поэтому взятая карточка хранится здесь.
type Drag = { cardId: string; laneId: string; fromStatusId: string; targets: Set<string> };

// Строка над доской: отказ базы или подсказка, почему плитку нельзя взять.
type Notice = { card: string; reason: string };

const NO_DRAG_TEXT: Record<MoveBlock, 'board.noDrag.artist' | 'board.noDrag.object' | 'board.noDrag.archived' | 'board.noDrag.rights'> = {
  artist: 'board.noDrag.artist',
  object: 'board.noDrag.object',
  archived: 'board.noDrag.archived',
  rights: 'board.noDrag.rights',
};

export function BoardView({
  me,
  data,
  lanes,
  cards,
  filters,
  seesAll,
  projectPmId,
  onOpen,
  onChanged,
}: {
  me: StaffMe;
  data: WorkData;
  lanes: Lane[];
  cards: Card[];
  filters: WorkFilters;
  seesAll: boolean;
  projectPmId: string | null;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const cardsById = indexById(cards);
  const typesById = indexById(data.cardTypes);
  const label = (card: Card) => tileLabel(card, cardsById, typesById);
  // Объекты, у которых есть стадии (среди карточек, что пришли человеку): их плитка выделена.
  const hasStages = new Set(
    cards.filter((card) => !card.is_archived).map((card) => card.parent_id).filter((id): id is string => !!id),
  );
  const tiles = boardTiles(cards, filters);
  const groups = boardGroups(data.statuses, tiles);
  const rows = boardRows(lanes, tiles, groups, tileOrder(cardsById, data.pipelineStages), filters.laneId);
  const columns = groups.flatMap((group) => group.statuses);
  const template = { gridTemplateColumns: `repeat(${columns.length}, minmax(176px, 1fr))` };

  if (rows.length === 0) return <p className="muted">{t('work.noLanes')}</p>;

  const targetsOf = (card: Card) =>
    moveTargets(me, card, {
      parent: card.parent_id ? (cardsById.get(card.parent_id) ?? null) : null,
      hasStages: hasStages.has(card.id),
      projectPmId,
      statuses: data.statuses,
    });

  function startDrag(event: DragEvent, card: Card) {
    const { targets, block } = targetsOf(card);
    if (block !== null || busyId !== null) {
      // Плитку не взять: перетаскивание отменяется, строка над доской объясняет почему.
      event.preventDefault();
      if (block !== null) setNotice({ card: label(card).title, reason: t(NO_DRAG_TEXT[block]) });
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    // Без данных Firefox перетаскивание не начинает.
    event.dataTransfer.setData('text/plain', card.id);
    setNotice(null);
    setDrag({ cardId: card.id, laneId: card.lane_id, fromStatusId: card.status_id, targets });
  }

  function accepts(laneId: string, statusId: string): boolean {
    return drag !== null && drag.laneId === laneId && drag.targets.has(statusId);
  }

  async function drop(statusId: string) {
    if (!drag) return;
    const card = cardsById.get(drag.cardId);
    setDrag(null);
    if (!card) return;
    setBusyId(card.id);
    try {
      await moveCard(card.id, statusId);
      onChanged();
    } catch (error) {
      setNotice({ card: label(card).title, reason: errorText(error) });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      {notice && (
        <p className="notice board-notice" role="status">
          <span>{t('board.notice', { card: notice.card, reason: notice.reason })}</span>
          <button type="button" className="link" onClick={() => setNotice(null)}>
            {t('board.dismiss')}
          </button>
        </p>
      )}
      <div className={drag ? 'board-scroll dragging' : 'board-scroll'}>
        <div className="board">
          <div className="board-head board-grid" style={template}>
            {groups.map((group) => (
              <div key={group.category} className="board-category cap" style={{ gridColumn: `span ${group.statuses.length}` }}>
                {statusCategoryLabel(group.category)}
                {drag && (group.category === 'review' || group.category === 'done') && (
                  <span className="board-category-hint"> · {t('board.byReviewActions')}</span>
                )}
              </div>
            ))}
            {columns.map((status) => (
              <div key={status.id} className="board-status">
                <span>{status.name}</span>
                <span className="muted">{columnCount(rows, status.id)}</span>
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
                {columns.map((status) => {
                  const ok = accepts(row.lane.id, status.id);
                  const origin = drag !== null && drag.laneId === row.lane.id && drag.fromStatusId === status.id;
                  const cellClass = ['board-cell', drag ? (ok ? 'drop-ok' : origin ? '' : 'drop-no') : '']
                    .filter(Boolean)
                    .join(' ');
                  return (
                    <div
                      key={status.id}
                      className={cellClass}
                      onDragOver={(event) => {
                        if (!accepts(row.lane.id, status.id)) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                      }}
                      onDrop={(event) => {
                        if (!accepts(row.lane.id, status.id)) return;
                        event.preventDefault();
                        void drop(status.id);
                      }}
                    >
                      {(row.cells.get(status.id) ?? []).map((card) => (
                        <Tile
                          key={card.id}
                          card={card}
                          data={data}
                          label={label(card)}
                          count={stageCount(card, cards, data.statuses, seesAll)}
                          shell={hasStages.has(card.id)}
                          movable={targetsOf(card).block === null}
                          busy={busyId === card.id}
                          lifted={drag?.cardId === card.id}
                          onOpen={onOpen}
                          onDragStart={(event) => startDrag(event, card)}
                          onDragEnd={() => setDrag(null)}
                        />
                      ))}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

// Плитка. У объекта со стадиями (shell) — своё оформление (класс tile-object) и строка
// «N of M stages done», если человек видит все карточки. Элемент с ролью кнопки, а не <button>:
// кнопку с draggable браузеры перетаскивают не все. Щелчок и Enter или пробел открывают панель;
// перетаскивание браузер начинает только после сдвига мыши и щелчка после него не бывает.
function Tile({
  card,
  data,
  label,
  count,
  shell,
  movable,
  busy,
  lifted,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  card: Card;
  data: WorkData;
  label: { title: string; badge: string };
  count: StageCount | null;
  shell: boolean;
  movable: boolean;
  busy: boolean;
  lifted: boolean;
  onOpen: (id: string) => void;
  onDragStart: (event: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const archived = card.is_on_board === false;
  const classes = [
    'tile',
    shell ? 'tile-object' : '',
    archived ? 'dimmed' : '',
    movable ? 'tile-movable' : '',
    lifted ? 'tile-lifted' : '',
  ]
    .filter(Boolean)
    .join(' ');
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen(card.id);
    }
  }
  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      aria-busy={busy || undefined}
      className={classes}
      onClick={() => onOpen(card.id)}
      onKeyDown={onKeyDown}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <span className="tile-top">
        <span className="tile-title">{label.title}</span>
        {label.badge && <span className="badge">{label.badge}</span>}
      </span>
      {count && <span className="tile-count">{t('work.stagesDone', { done: count.done, total: count.total })}</span>}
      <span className="tile-person">{personName(data, card.assignee_id)}</span>
      {busy && <span className="tile-person">{t('board.moving')}</span>}
      {(card.is_on_hold || archived) && (
        <span className="tile-tags">
          {card.is_on_hold && <Tag tone="warn">{t('card.onHold')}</Tag>}
          {archived && <Tag>{t('common.archived')}</Tag>}
        </span>
      )}
    </div>
  );
}
