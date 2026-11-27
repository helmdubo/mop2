// Доска: столбцы — статусы по категориям, строки — темы проекта. Объект со стадиями — рамка на всю
// ширину темы с заголовком, его стадии внутри по столбцам; одиночные карточки — плитками после
// рамок (решение Founder 2026-11-27, бриф редакции 171). Только для просмотра: перетаскивания нет,
// щелчок открывает панель карточки. Раскладку считает boardLayout() в cards.ts.
import { useState } from 'react';
import {
  boardGroups,
  boardLayout,
  boardTiles,
  columnCount,
  indexById,
  shownStatusId,
  tileLabel,
  type BoardFrame,
  type StageCount,
  type WorkFilters,
} from '../cards';
import { t, tPlural } from '../i18n';
import { statusCategoryLabel } from '../labels';
import type { Card, Lane, Status } from '../types';
import { Tag } from '../ui';
import { personName, statusName, typeName, type WorkData } from './workData';

// Свёрнутые рамки запоминаются у зрителя в этом браузере. Без хранилища всё развёрнуто.
const COLLAPSED_KEY = 'mop.board.collapsed';

function readCollapsed(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeCollapsed(ids: Set<string>): void {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...ids]));
  } catch {
    // Не запомнили — не страшно.
  }
}

export function BoardView({
  data,
  lanes,
  cards,
  filters,
  seesAll,
  onOpen,
}: {
  data: WorkData;
  lanes: Lane[];
  cards: Card[];
  filters: WorkFilters;
  seesAll: boolean;
  onOpen: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(readCollapsed);
  const cardsById = indexById(cards);
  const typesById = indexById(data.cardTypes);
  const groups = boardGroups(data.statuses, boardTiles(cards, filters));
  const rows = boardLayout(lanes, cards, groups, filters, {
    statuses: data.statuses,
    types: data.cardTypes,
    pipelineStages: data.pipelineStages,
    seesAllCards: seesAll,
  });
  const columns = groups.flatMap((group) => group.statuses);
  const template = { gridTemplateColumns: `repeat(${columns.length}, minmax(176px, 1fr))` };

  function toggle(id: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeCollapsed(next);
      return next;
    });
  }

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
              <span className="muted">{columnCount(rows, status.id)}</span>
            </div>
          ))}
        </div>
        {rows.map((row) => (
          <section key={row.lane.id} className="board-lane" aria-label={row.lane.name}>
            <div className="board-lane-head cap">
              <span className="board-lane-name">{row.lane.name}</span>
              <span>
                {row.frames.length > 0
                  ? t('work.laneCount', {
                      objects: tPlural('work.objects', row.frames.length),
                      cards: tPlural('work.cards', row.tiles),
                    })
                  : tPlural('work.cards', row.tiles)}
              </span>
              {row.lane.is_archived && <Tag>{t('common.archived')}</Tag>}
            </div>
            {row.frames.map((frame) => (
              <ObjectFrame
                key={frame.object.id}
                frame={frame}
                data={data}
                columns={columns}
                template={template}
                collapsed={collapsed.has(frame.object.id)}
                onToggle={() => toggle(frame.object.id)}
                onOpen={onOpen}
              />
            ))}
            {row.looseCount > 0 && (
              <div className="board-grid board-loose" style={template}>
                {columns.map((status) => (
                  <div key={status.id} className="board-cell">
                    {(row.loose.get(status.id) ?? []).map((card) => (
                      <Tile
                        key={card.id}
                        card={card}
                        data={data}
                        label={tileLabel(card, cardsById, typesById)}
                        onOpen={onOpen}
                      />
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function countText(count: StageCount): string {
  const base = t('work.stagesDone', { done: count.done, total: count.total });
  return count.shown !== count.total ? `${base} · ${t('work.stagesShown', { shown: count.shown })}` : base;
}

function ObjectFrame({
  frame,
  data,
  columns,
  template,
  collapsed,
  onToggle,
  onOpen,
}: {
  frame: BoardFrame;
  data: WorkData;
  columns: Status[];
  template: { gridTemplateColumns: string };
  collapsed: boolean;
  onToggle: () => void;
  onOpen: (id: string) => void;
}) {
  const object = frame.object;
  const archived = object.is_on_board === false || object.is_archived;
  const bodyId = `frame-${object.id}`;
  return (
    <div className={archived ? 'board-frame dimmed' : 'board-frame'}>
      <div className="board-frame-head">
        <button
          type="button"
          className="ghost frame-toggle"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          aria-label={collapsed ? t('work.expand') : t('work.collapse')}
          title={collapsed ? t('work.expand') : t('work.collapse')}
          onClick={onToggle}
        >
          {collapsed ? '▸' : '▾'}
        </button>
        <button type="button" className="link frame-name" onClick={() => onOpen(object.id)}>
          {object.name}
        </button>
        <span className="badge">{typeName(data, object.card_type_id)}</span>
        <Tag>{statusName(data, shownStatusId(object))}</Tag>
        {frame.count && <span className="muted">{countText(frame.count)}</span>}
        {object.is_on_hold && <Tag tone="warn">{t('card.onHold')}</Tag>}
        {archived && <Tag>{t('common.archived')}</Tag>}
      </div>
      {!collapsed && (
        <div id={bodyId} className="board-grid board-frame-body" style={template}>
          {columns.map((status) => (
            <div key={status.id} className="board-cell">
              {(frame.cells.get(status.id) ?? []).map((stage) => (
                <StageTile key={stage.id} stage={stage} data={data} onOpen={onOpen} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Плитка стадии внутри рамки: название стадии, ответственный, «On hold». Объект уже в заголовке.
function StageTile({ stage, data, onOpen }: { stage: Card; data: WorkData; onOpen: (id: string) => void }) {
  const archived = stage.is_on_board === false;
  return (
    <button type="button" className={archived ? 'tile compact dimmed' : 'tile compact'} onClick={() => onOpen(stage.id)}>
      <span className="tile-title">{stage.name}</span>
      <span className="tile-person">{personName(data, stage.assignee_id)}</span>
      {(stage.is_on_hold || stage.is_archived) && (
        <span className="tile-tags">
          {stage.is_on_hold && <Tag tone="warn">{t('card.onHold')}</Tag>}
          {stage.is_archived && <Tag>{t('common.archived')}</Tag>}
        </span>
      )}
    </button>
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
