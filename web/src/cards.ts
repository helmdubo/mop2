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

function byCodePoints(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Порядок столбцов внутри категории: position, затем название побайтно, затем id. Ровно этот порядок
// берёт база, когда ищет самую отстающую стадию объекта (effective_status_id, миграция
// 20261127130000: s.position, s.name collate "C", s.id), поэтому «самый левый столбец» на доске и в
// базе один и тот же.
export function compareStatuses(a: Status, b: Status): number {
  return a.position - b.position || byCodePoints(a.name, b.name) || byCodePoints(a.id, b.id);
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

// Плитки доски (решение Founder 2026-11-27, бриф редакции 172): на доске видны все карточки —
// объекты, стадии, задачи. Объект со стадиями — такая же плитка, в столбце статуса, который
// выводит база (effective_status_id). Фильтры ячейки и ответственного отбирают каждую плитку
// саму по себе; плитка объекта остаётся всегда, когда показана хотя бы одна его стадия, чтобы
// стадии не висели без родителя.
export function boardTiles(cards: readonly Card[], filters: WorkFilters): Card[] {
  const inLane = visibleCards(cards, filters.showArchived).filter(
    (card) => filters.laneId === ANY || card.lane_id === filters.laneId,
  );
  const passed = inLane.filter((card) => matchesPeople(card, filters));
  const parentsOfPassed = new Set(passed.map((card) => card.parent_id).filter(Boolean));
  return inLane.filter((card) => matchesPeople(card, filters) || parentsOfPassed.has(card.id));
}

export type BoardGroup = { category: StatusCategory; statuses: Status[] };

// Столбцы: статусы справочника по порядку, сгруппированные по четырём категориям. Статус в архиве
// показывается, только если на нём стоит плитка.
export function boardGroups(statuses: readonly Status[], tiles: readonly Card[]): BoardGroup[] {
  const used = new Set(tiles.map(shownStatusId));
  const shown = statuses.filter((status) => !status.is_archived || used.has(status.id));
  return CATEGORY_ORDER.map((category) => ({
    category,
    statuses: shown.filter((status) => status.category === category).sort(compareStatuses),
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
  compare: (a: Card, b: Card) => number,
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
      for (const list of cells.values()) list.sort(compare);
      return { lane, cells, count: inLane.length };
    })
    .filter((row) => !row.lane.is_archived || row.count > 0);
}

// Порядок стадий объекта: как в пайплайне объекта (тот же, что у столбцов дерева); стадии сверх
// пайплайна (добавленные через Add stage) — после них, по названию.
export function compareStages(
  cardsById: Map<string, Card>,
  pipelineStages: readonly PipelineStage[],
): (a: Card, b: Card) => number {
  const rank = (stage: Card): number => {
    const pipelineId = stage.parent_id ? cardsById.get(stage.parent_id)?.pipeline_id : null;
    const found = pipelineStages.find(
      (item) => item.pipeline_id === pipelineId && item.card_type_id === stage.card_type_id,
    );
    return found ? found.position : Number.POSITIVE_INFINITY;
  };
  return (a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra < rb ? -1 : 1;
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  };
}

export function sortStages(
  stages: readonly Card[],
  cardsById: Map<string, Card>,
  pipelineStages: readonly PipelineStage[],
): Card[] {
  return [...stages].sort(compareStages(cardsById, pipelineStages));
}

// Порядок плиток в клетке доски: по названию карточки верхнего уровня (у стадии — её объекта);
// внутри одного объекта — сначала плитка объекта, затем его стадии в порядке пайплайна.
// Одиночные карточки встают в общий порядок по своему названию.
export function tileOrder(
  cardsById: Map<string, Card>,
  pipelineStages: readonly PipelineStage[],
): (a: Card, b: Card) => number {
  const stages = compareStages(cardsById, pipelineStages);
  const top = (card: Card): Card => (card.parent_id ? (cardsById.get(card.parent_id) ?? card) : card);
  return (a, b) => {
    const ta = top(a);
    const tb = top(b);
    const byTop = ta.name.localeCompare(tb.name) || ta.id.localeCompare(tb.id);
    if (byTop !== 0) return byTop;
    if (a.id === ta.id) return b.id === tb.id ? 0 : -1;
    if (b.id === tb.id) return 1;
    return stages(a, b);
  };
}

// Счётчик «N of M stages done» на плитке объекта: по всем его стадиям не в архиве. null — счётчика
// нет: у карточки нет стадий, или человек видит не все карточки (художник, Cell Lead) — часть
// стадий ему не приходит, и число было бы неверным.
export type StageCount = { done: number; total: number };

export function stageCount(
  object: Card,
  cards: readonly Card[],
  statuses: readonly Status[],
  seesAll: boolean,
): StageCount | null {
  if (!seesAll || object.parent_id) return null;
  const stages = cards.filter((card) => card.parent_id === object.id && !card.is_archived);
  if (stages.length === 0) return null;
  const done = new Set(statuses.filter((status) => status.category === 'done').map((status) => status.id));
  return { done: stages.filter((stage) => done.has(stage.status_id)).length, total: stages.length };
}

// Видит ли человек все карточки (Team Lead, PM, Founder) — как private.sees_all_cards() в вебе.
export function seesAllCards(me: Pick<WhoAmI, 'roles'>): boolean {
  return me.roles.some((role) => ['team_lead', 'pm', 'founder'].includes(role.role_key));
}

// Сколько плиток в столбце по всем строкам доски (плитки объектов тоже).
export function columnCount(rows: readonly BoardRow[], statusId: string): number {
  return rows.reduce((sum, row) => sum + (row.cells.get(statusId)?.length ?? 0), 0);
}

// Есть ли у объекта стадии не в архиве (тогда его статус выводится из стадий и вручную не
// ставится). Считается по всем карточкам проекта, которые видит человек, независимо от фильтров
// и «Show archived». Стадии, которых человек не видит (другая ячейка), сюда не попадают: это
// знает только база.
export function objectHasStages(card: Card, cards: readonly Card[]): boolean {
  return cards.some((item) => item.parent_id === card.id && !item.is_archived);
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

// Состоит ли человек в ячейке художником или лидом (как private.is_member_of_cell()).
function isMemberOfCell(me: Me, cellId: string | null): boolean {
  return (
    cellId !== null &&
    me.roles.some((role) => (role.role_key === 'artist' || role.role_key === 'cell_lead') && role.cell_id === cellId)
  );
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
  requeue: boolean;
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
  requeue: false,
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
  // PM проекта карточки (project.pm_person_id); нет — никто не PM этого проекта.
  projectPmId?: string | null;
};

// Какие кнопки показать на карточке. Повторяет права функций базы:
// - править, переносить между темами, добавлять стадии — create_cards или лид ячейки карточки;
// - переносить между ячейками — только distribute_cards (лиду без галочки — нет);
// - назначать людей — assign_cards или лид ячейки карточки;
// - статус внутри категории — лид ячейки карточки, а до ревью и ответственный (пока он художник
//   или лид её ячейки);
// - взять в работу и вернуть в очередь — как private.start_right(): ответственный, а за него лид
//   ячейки карточки, PM её проекта, Team Lead и Founder. Человеку, у которого все роли —
//   художник, кнопок в вебе нет совсем: он работает в Discord;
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
  const worksOn = worksOnCard(me, card);
  const earlyCategory = context.category === 'queue' || context.category === 'work';
  const start = mayStart(me, card, context.projectPmId ?? null);
  return {
    edit,
    addStage: edit && !card.parent_id && context.kind === 'object',
    distribute: can(me, 'distribute_cards'),
    assign: can(me, 'assign_cards') || lead,
    // Как card_set_status: лид ячейки — в любой категории, ответственный — до ревью.
    setStatus: (lead || (worksOn && earlyCategory)) && !context.hasStages,
    // Как card_take: карточка в очереди, не «On hold», не оболочка со стадиями. Есть ли
    // ответственный и в ячейке ли он, проверяет база и отвечает понятным отказом.
    take: start && context.category === 'queue' && !card.is_on_hold && !context.hasStages,
    // Как card_requeue: карточка в работе, не оболочка; «On hold» не мешает.
    requeue: start && context.category === 'work' && !context.hasStages,
    hold: mayHold && !card.is_on_hold,
    release: mayHold && card.is_on_hold,
    archive: mayArchive,
    restore: false,
  };
}

// Как private.works_on_card(): ответственный, пока у него действует роль художника или лида
// в ячейке карточки (вторая роль — PM, Team Lead — этого не меняет).
function worksOnCard(me: Me, card: Card): boolean {
  return me.person !== null && card.assignee_id === me.person.id && isMemberOfCell(me, card.cell_id);
}

function hasRole(me: Me, key: string): boolean {
  return me.roles.some((role) => role.role_key === key);
}

// Как private.start_right() в вебе: начать карточку и вернуть её в очередь может ответственный,
// а за него — лид ячейки карточки, PM её проекта (действующая роль PM и project.pm_person_id),
// Team Lead и Founder (решения Founder 2026-11-27 и 2026-11-28).
function mayStart(me: Me, card: Card, projectPmId: string | null): boolean {
  if (!me.person) return false;
  return (
    worksOnCard(me, card) ||
    isLeadOf(me, card.cell_id) ||
    (hasRole(me, 'pm') && projectPmId === me.person.id) ||
    hasRole(me, 'team_lead') ||
    hasRole(me, 'founder')
  );
}

// ---------------------------------------------------------------------------------------------
// Перетаскивание на доске
// ---------------------------------------------------------------------------------------------

// Почему плитку нельзя взять: художник в вебе не двигает карточки (он работает в Discord),
// объект со стадиями идёт за стадиями, с карточкой в архиве действий нет, у человека нет права.
export type MoveBlock = 'artist' | 'object' | 'archived' | 'rights';

export type MoveContext = {
  parent: Card | null;
  hasStages: boolean;
  projectPmId: string | null;
  statuses: readonly Status[];
};

export type MoveTargets = { targets: Set<string>; block: MoveBlock | null };

// Куда можно бросить плитку: статусы (не в архиве), куда card_move базы пропустит этого человека.
// Решает только по ПРАВУ человека и по самой плитке — объект со стадиями, архив. Предусловия
// карточки (нет ответственного, он ушёл из ячейки, «On hold») не учитываются: плитку можно
// бросить, а база ответит понятным отказом. В ревью и в «Готово» и из них — никогда: это
// действия ревью и приёмки. Перенос в другую тему доска не делает (это решает экран).
export function moveTargets(me: Me, card: Card, context: MoveContext): MoveTargets {
  const none = (block: MoveBlock): MoveTargets => ({ targets: new Set(), block });
  if (!me.person || isArtistOnly(me)) return none('artist');
  if (context.hasStages) return none('object');
  if (card.is_archived || context.parent?.is_archived || card.is_on_board === false) return none('archived');

  const from = context.statuses.find((status) => status.id === card.status_id)?.category ?? null;
  const open = context.statuses.filter((status) => !status.is_archived && status.id !== card.status_id);
  const inCategory = (category: StatusCategory) => open.filter((status) => status.category === category);
  // Как card_set_status: лид ячейки — в любой категории, ответственный — в очереди и в работе.
  const within = isLeadOf(me, card.cell_id) || (worksOnCard(me, card) && (from === 'queue' || from === 'work'));
  const start = mayStart(me, card, context.projectPmId);

  const targets = new Set<string>();
  if (from !== null && within) inCategory(from).forEach((status) => targets.add(status.id));
  if (from === 'queue' && start) inCategory('work').forEach((status) => targets.add(status.id));
  if (from === 'work' && start) inCategory('queue').forEach((status) => targets.add(status.id));
  return { targets, block: targets.size > 0 ? null : 'rights' };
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

export type PersonOption = { id: string; name: string; outside: boolean };

// Варианты выбора человека. Если стоящего сейчас человека среди подходящих нет (ушёл из ячейки,
// роль закончилась), он остаётся отдельным вариантом с пометкой outside: список показывает правду,
// а выбор «никого» уходит в базу пустым значением.
export function personOptions(
  candidates: readonly Person[],
  currentId: string | null,
  persons: readonly Person[],
): PersonOption[] {
  const options = candidates.map((person) => ({ id: person.id, name: person.display_name, outside: false }));
  if (currentId && !candidates.some((person) => person.id === currentId)) {
    const name = persons.find((person) => person.id === currentId)?.display_name ?? '';
    options.unshift({ id: currentId, name, outside: true });
  }
  return options;
}

// Читает все строки постранично. Сервер может отдать меньше, чем просили (у API свой предел строк),
// поэтому следующая страница начинается со смещения на число реально полученных строк, а чтение
// заканчивается только на пустой странице. Строка, пришедшая второй раз (её переименовали между
// запросами, и она сдвинулась в порядке), остаётся одна — по ключу keyOf, первая пришедшая.
export async function readAllPages<T>(
  readPage: (from: number, to: number) => Promise<T[]>,
  keyOf: (row: T) => unknown,
  pageSize = 1000,
): Promise<T[]> {
  const all: T[] = [];
  const seen = new Set<unknown>();
  for (let from = 0; ; ) {
    const page = await readPage(from, from + pageSize - 1);
    if (page.length === 0) return all;
    for (const row of page) {
      const key = keyOf(row);
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(row);
    }
    from += page.length;
  }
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
