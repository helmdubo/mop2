// Чистая логика экранов «Work» без запросов и без React: что показать на доске и в дереве и
// какие кнопки показать человеку. Правил здесь нет: что разрешено, решает база (функции card_*),
// а статус объекта со стадиями и «на доске ли карточка» она считает сама (effective_status_id,
// is_on_board). Кнопки — только подсказка: условия повторяют права базы, чтобы не показывать
// заведомо отказанное действие, а отказ базы всё равно показывается как есть.
import type {
  Card,
  CardKind,
  CardMember,
  CardType,
  Lane,
  OnHoldChange,
  Person,
  PipelineStage,
  Project,
  RoleAssignment,
  Status,
  StatusCategory,
  StatusChange,
  WhoAmI,
} from './types';

export const CATEGORY_ORDER: readonly StatusCategory[] = ['queue', 'work', 'review', 'done'];

// Значение фильтра «все» и «не задано» (нет ячейки, нет ответственного).
export const ANY = '';
export const NONE = 'none';

export type WorkFilters = {
  laneId: string;
  cellId: string;
  assigneeId: string;
  showArchived: boolean;
};

export const NO_FILTERS: WorkFilters = { laneId: ANY, cellId: ANY, assigneeId: ANY, showArchived: false };

// Статус для показа: у объекта со стадиями его выводит база.
export function shownStatusId(card: Card): string {
  return card.effective_status_id ?? card.status_id;
}

// На доске ли карточка (она и её объект не в архиве). Ответ базы; без него — по своему флагу.
export function onBoard(card: Card): boolean {
  return card.is_on_board ?? !card.is_archived;
}

function byName(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name);
}

function byPosition<T extends { position: number; name: string }>(a: T, b: T): number {
  return a.position - b.position || byName(a, b);
}

export function indexById<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

// Карточки, которые видны при этом положении «Show archived».
export function visibleCards(cards: readonly Card[], showArchived: boolean): Card[] {
  return showArchived ? [...cards] : cards.filter(onBoard);
}

// Подходит ли карточка под фильтры ячейки и ответственного (тема проверяется отдельно).
export function matchesPeople(card: Card, filters: WorkFilters): boolean {
  if (filters.cellId !== ANY && (card.cell_id ?? NONE) !== filters.cellId) return false;
  if (filters.assigneeId !== ANY && (card.assignee_id ?? NONE) !== filters.assigneeId) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Доска
// ---------------------------------------------------------------------------------------------

// Плитки доски. Объект со стадиями показан своими стадиями, его собственной плитки нет; объект,
// у которого видимых стадий нет (их нет совсем, все в архиве или человеку видна только сама
// оболочка), показан своей плиткой со статусом, который выводит база. Стадии без оболочки и
// задачи — своими плитками.
export function boardTiles(cards: readonly Card[], filters: WorkFilters): Card[] {
  const shown = visibleCards(cards, filters.showArchived);
  const withStages = new Set(shown.filter((card) => card.parent_id).map((card) => card.parent_id));
  return shown
    .filter((card) => !withStages.has(card.id))
    .filter((card) => filters.laneId === ANY || card.lane_id === filters.laneId)
    .filter((card) => matchesPeople(card, filters));
}

export type BoardGroup = { category: StatusCategory; statuses: Status[] };

// Столбцы: статусы справочника по порядку, сгруппированные по четырём категориям. Статус в архиве
// показывается, только если на нём стоит плитка.
export function boardGroups(statuses: readonly Status[], tiles: readonly Card[]): BoardGroup[] {
  const used = new Set(tiles.map(shownStatusId));
  const shown = statuses.filter((status) => !status.is_archived || used.has(status.id));
  return CATEGORY_ORDER.map((category) => ({
    category,
    statuses: shown.filter((status) => status.category === category).sort(byPosition),
  })).filter((group) => group.statuses.length > 0);
}

export type BoardRow = { lane: Lane; cells: Map<string, Card[]>; count: number };

// Подпись плитки: у стадии объекта — название объекта и название стадии, у остальных — своё
// название и тип.
export type TileLabel = { title: string; badge: string };

export function tileLabel(card: Card, cardsById: Map<string, Card>, typesById: Map<string, CardType>): TileLabel {
  const parent = card.parent_id ? cardsById.get(card.parent_id) : undefined;
  if (parent) return { title: parent.name, badge: card.name };
  return { title: card.name, badge: typesById.get(card.card_type_id)?.name ?? '' };
}

// Строки — темы проекта по порядку. Тема в архиве показывается, только если в ней есть плитки;
// при фильтре по теме — только она.
export function boardRows(
  lanes: readonly Lane[],
  tiles: readonly Card[],
  groups: readonly BoardGroup[],
  label: (card: Card) => TileLabel,
  laneId: string = ANY,
): BoardRow[] {
  const columnIds = groups.flatMap((group) => group.statuses.map((status) => status.id));
  return [...lanes]
    .sort(byPosition)
    .filter((lane) => laneId === ANY || lane.id === laneId)
    .map((lane) => {
      const inLane = tiles.filter((card) => card.lane_id === lane.id);
      const cells = new Map<string, Card[]>(columnIds.map((id) => [id, []]));
      for (const card of inLane) cells.get(shownStatusId(card))?.push(card);
      for (const list of cells.values()) {
        list.sort((a, b) => {
          const la = label(a);
          const lb = label(b);
          return la.title.localeCompare(lb.title) || la.badge.localeCompare(lb.badge);
        });
      }
      return { lane, cells, count: inLane.length };
    })
    .filter((row) => !row.lane.is_archived || row.count > 0);
}

// ---------------------------------------------------------------------------------------------
// Дерево: таблица «объект × стадия» в теме
// ---------------------------------------------------------------------------------------------

export type TreeColumn = { cardTypeId: string; name: string };
export type TreeRow = { card: Card; stages: Map<string, Card[]> };
export type LaneTable = { columns: TreeColumn[]; rows: TreeRow[] };

// Строка — карточка верхнего уровня темы (объект, стадия без оболочки, задача); столбцы — стадии
// пайплайнов её объектов по порядку, затем стадии, добавленные сверх пайплайна (по названию).
// Строка остаётся, если под фильтры подходит она сама или хоть одна её стадия.
export function laneTable(
  cards: readonly Card[],
  laneId: string,
  types: readonly CardType[],
  pipelineStages: readonly PipelineStage[],
  filters: WorkFilters,
): LaneTable {
  const typesById = indexById(types);
  const shown = visibleCards(cards, filters.showArchived);
  const shownIds = new Set(shown.map((card) => card.id));
  const tops = shown
    .filter((card) => card.lane_id === laneId && (!card.parent_id || !shownIds.has(card.parent_id)))
    .sort(byName);
  const children = new Map<string, Card[]>();
  for (const card of shown) {
    if (!card.parent_id || !shownIds.has(card.parent_id)) continue;
    const list = children.get(card.parent_id) ?? [];
    list.push(card);
    children.set(card.parent_id, list);
  }

  const rows: TreeRow[] = [];
  for (const card of tops) {
    const own = (children.get(card.id) ?? []).sort(byName);
    if (!matchesPeople(card, filters) && !own.some((stage) => matchesPeople(stage, filters))) continue;
    const stages = new Map<string, Card[]>();
    for (const stage of own) {
      const list = stages.get(stage.card_type_id) ?? [];
      list.push(stage);
      stages.set(stage.card_type_id, list);
    }
    rows.push({ card, stages });
  }

  const columns: TreeColumn[] = [];
  const seen = new Set<string>();
  const add = (cardTypeId: string) => {
    if (seen.has(cardTypeId)) return;
    seen.add(cardTypeId);
    columns.push({ cardTypeId, name: typesById.get(cardTypeId)?.name ?? '' });
  };
  const pipelineIds = [...new Set(rows.map((row) => row.card.pipeline_id).filter((id): id is string => !!id))];
  for (const pipelineId of pipelineIds) {
    pipelineStages
      .filter((stage) => stage.pipeline_id === pipelineId)
      .sort((a, b) => a.position - b.position)
      .forEach((stage) => add(stage.card_type_id));
  }
  const extra = rows
    .flatMap((row) => [...row.stages.keys()])
    .filter((id) => !seen.has(id))
    .map((id) => ({ id, name: typesById.get(id)?.name ?? '' }));
  [...new Map(extra.map((item) => [item.id, item])).values()].sort(byName).forEach((item) => add(item.id));

  return { columns, rows };
}

// ---------------------------------------------------------------------------------------------
// Кто я: какие кнопки показать
// ---------------------------------------------------------------------------------------------

type Me = Pick<WhoAmI, 'roles' | 'permissions'> & { person: { id: string } | null };

function can(me: Me, permission: string): boolean {
  return me.permissions.includes(permission);
}

// Все действующие роли человека — художник: в вебе он только смотрит свои карточки.
export function isArtistOnly(me: Me): boolean {
  return me.roles.length > 0 && me.roles.every((role) => role.role_key === 'artist');
}

export function leadCellIds(me: Me): string[] {
  return me.roles.filter((role) => role.role_key === 'cell_lead' && role.cell_id).map((role) => role.cell_id as string);
}

function isLeadOf(me: Me, cellId: string | null): boolean {
  return cellId !== null && leadCellIds(me).includes(cellId);
}

// Кнопка «New object»: галочка create_cards или лид ячейки (тогда только в своей ячейке).
export function canCreateCards(me: Me): boolean {
  if (isArtistOnly(me)) return false;
  return can(me, 'create_cards') || leadCellIds(me).length > 0;
}

// Ячейки, которые можно выбрать при создании; allowNone — можно ли оставить без ячейки.
export function creatableCells<T extends { id: string; is_archived: boolean }>(
  me: Me,
  cells: readonly T[],
): { cells: T[]; allowNone: boolean } {
  const active = cells.filter((cell) => !cell.is_archived);
  if (can(me, 'create_cards')) return { cells: active, allowNone: true };
  const own = leadCellIds(me);
  return { cells: active.filter((cell) => own.includes(cell.id)), allowNone: false };
}

export type CardRights = {
  edit: boolean;
  addStage: boolean;
  distribute: boolean;
  assign: boolean;
  setStatus: boolean;
  take: boolean;
  hold: boolean;
  release: boolean;
  archive: boolean;
  restore: boolean;
};

const NOTHING: CardRights = {
  edit: false,
  addStage: false,
  distribute: false,
  assign: false,
  setStatus: false,
  take: false,
  hold: false,
  release: false,
  archive: false,
  restore: false,
};

export type CardContext = {
  parent: Card | null;
  kind: CardKind | null;
  category: StatusCategory | null;
  hasStages: boolean;
};

// Какие кнопки показать на карточке. Повторяет права функций базы:
// - править, переносить между темами, добавлять стадии — create_cards или лид ячейки карточки;
// - переносить между ячейками — только distribute_cards (лиду без галочки — нет);
// - назначать людей — assign_cards или лид ячейки карточки;
// - статус внутри категории — лид ячейки карточки; взять в работу — ответственный-лид этой ячейки
//   (художнику кнопок в вебе нет: он работает в Discord);
// - «On hold» и архив — hold_cards / archive_cards или лид ячейки карточки;
// - с карточкой в архиве и со стадией объекта в архиве — только «вернуть» (у самой карточки).
export function cardRights(me: Me, card: Card, context: CardContext): CardRights {
  if (isArtistOnly(me) || !me.person) return NOTHING;
  const lead = isLeadOf(me, card.cell_id);
  const mayArchive = can(me, 'archive_cards') || lead;
  if (card.is_archived || context.parent?.is_archived) {
    return { ...NOTHING, restore: card.is_archived && mayArchive };
  }
  const edit = can(me, 'create_cards') || lead;
  const mayHold = can(me, 'hold_cards') || lead;
  return {
    edit,
    addStage: edit && !card.parent_id && context.kind === 'object',
    distribute: can(me, 'distribute_cards'),
    assign: can(me, 'assign_cards') || lead,
    setStatus: lead && !context.hasStages,
    take:
      lead &&
      card.assignee_id === me.person.id &&
      context.category === 'queue' &&
      !card.is_on_hold &&
      !context.hasStages,
    hold: mayHold && !card.is_on_hold,
    release: mayHold && card.is_on_hold,
    archive: mayArchive,
    restore: false,
  };
}

// ---------------------------------------------------------------------------------------------
// Кого предлагать в списках (база всё равно проверит выбор)
// ---------------------------------------------------------------------------------------------

function activePeople(
  persons: readonly Person[],
  assignments: readonly RoleAssignment[],
  test: (assignment: RoleAssignment) => boolean,
): Person[] {
  const ids = new Set(
    assignments.filter((assignment) => assignment.state === 'active' && test(assignment)).map((a) => a.person_id),
  );
  return persons
    .filter((person) => person.status === 'employee' && ids.has(person.id))
    .sort((a, b) => a.display_name.localeCompare(b.display_name));
}

// Ответственный — художник или лид ячейки карточки.
export function assigneeCandidates(persons: readonly Person[], assignments: readonly RoleAssignment[], cellId: string | null) {
  if (!cellId) return [];
  return activePeople(
    persons,
    assignments,
    (a) => a.cell_id === cellId && (a.role_key === 'artist' || a.role_key === 'cell_lead'),
  );
}

// Проверяющий — человек с действующей ролью Cell Lead (любой ячейки).
export function reviewerCandidates(persons: readonly Person[], assignments: readonly RoleAssignment[]) {
  return activePeople(persons, assignments, (a) => a.role_key === 'cell_lead');
}

// Исполнитель — художник или лид любой ячейки; наблюдатель — любой с действующей ролью.
export function memberCandidates(
  persons: readonly Person[],
  assignments: readonly RoleAssignment[],
  kind: CardMember['kind'],
) {
  return activePeople(persons, assignments, (a) =>
    kind === 'watcher' ? true : a.role_key === 'artist' || a.role_key === 'cell_lead',
  );
}

export function pmCandidates(persons: readonly Person[], assignments: readonly RoleAssignment[]) {
  return activePeople(persons, assignments, (a) => a.role_key === 'pm');
}

// Люди, которые стоят ответственными на карточках проекта (для фильтра).
export function assigneesOf(cards: readonly Card[], persons: readonly Person[]): Person[] {
  const ids = new Set(cards.map((card) => card.assignee_id).filter(Boolean));
  return persons.filter((person) => ids.has(person.id)).sort((a, b) => a.display_name.localeCompare(b.display_name));
}

// ---------------------------------------------------------------------------------------------
// Разное
// ---------------------------------------------------------------------------------------------

// Проект доски: запомненный, если он ещё есть; иначе первый не в архиве по названию.
export function pickProject(projects: readonly Project[], remembered: string | null): Project | null {
  const found = remembered ? projects.find((project) => project.id === remembered) : undefined;
  if (found) return found;
  return [...projects].filter((project) => !project.is_archived).sort(byName)[0] ?? null;
}

// Тред Discord: у стадии объекта своего треда нет, она живёт в треде объекта.
export function threadUrl(card: Card, parent: Card | null): string | null {
  const source = card.discord_thread_id ? card : parent?.discord_thread_id ? parent : null;
  if (!source?.discord_thread_id || !source.discord_guild_id) return null;
  return `https://discord.com/channels/${source.discord_guild_id}/${source.discord_thread_id}`;
}

// Будет ли у карточки свой тред: у объекта и у стадии без оболочки — да, у задачи — нет.
export function getsThread(card: Card, kind: CardKind | null): boolean {
  if (card.parent_id) return false;
  return kind === 'object' || kind === 'stage';
}

export type HistoryItem =
  | { kind: 'status'; at: string; id: number; change: StatusChange }
  | { kind: 'hold'; at: string; id: number; change: OnHoldChange };

// История карточки: смены статуса и «On hold», новые сверху.
export function cardHistory(statusChanges: readonly StatusChange[], holdChanges: readonly OnHoldChange[]): HistoryItem[] {
  const items: HistoryItem[] = [
    ...statusChanges.map((change) => ({ kind: 'status' as const, at: change.at, id: change.id, change })),
    ...holdChanges.map((change) => ({ kind: 'hold' as const, at: change.at, id: change.id, change })),
  ];
  return items.sort((a, b) => {
    const diff = new Date(b.at).getTime() - new Date(a.at).getTime();
    if (diff !== 0) return diff;
    if (a.kind !== b.kind) return a.kind === 'hold' ? -1 : 1;
    return b.id - a.id;
  });
}

// Причина текущей отметки «On hold»: из последней постановки.
export function holdReason(card: Card, holdChanges: readonly OnHoldChange[]): string | null {
  if (!card.is_on_hold) return null;
  const last = [...holdChanges].filter((change) => change.is_on_hold).sort((a, b) => b.id - a.id)[0];
  return last?.reason ?? null;
}
