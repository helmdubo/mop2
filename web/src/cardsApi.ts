// Запросы веба для карточек (шаг 2, часть B). Читать карточки можно таблицей (RLS отдаёт только
// видимые), менять — только функциями базы: прав на запись в card и её историю нет ни у кого.
// Каждая функция сама проверяет, кто её вызывает; её отказ приходит ошибкой с кодом.
import type { PostgrestError } from '@supabase/supabase-js';
import { readAllPages } from './cards';
import { CARD_RPC, CARD_SELECT, type CardRpcArgs, type CardRpcName } from './cardRpc';
import { MopError, databaseErrorText } from './errors';
import { supabase } from './supabase';
import type { Card, CardMember, CardMemberKind, OnHoldChange, StatusChange } from './types';

type QueryResult = { data: unknown; error: PostgrestError | null };

async function rows<T>(query: PromiseLike<QueryResult>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new MopError(databaseErrorText(error));
  return (data ?? []) as T[];
}

// Вызов функции базы. Все аргументы из таблицы CARD_RPC передаются всегда (null — «пусто»):
// так вызов не зависит от значений по умолчанию в базе. Функции без ответа проверяются только по
// ошибке: пустой ответ у них не значит «нет прав».
async function call<N extends CardRpcName>(name: N, args: CardRpcArgs<N>): Promise<unknown> {
  const payload: Record<string, unknown> = {};
  for (const key of CARD_RPC[name]) payload[key] = (args as Record<string, unknown>)[key] ?? null;
  const { data, error } = await supabase.rpc(name, payload);
  if (error) throw new MopError(databaseErrorText(error));
  return data;
}

// ---------------------------------------------------------------------------------------------
// Чтение
// ---------------------------------------------------------------------------------------------

// Все видимые карточки проекта. API отдаёт ограниченное число строк за запрос, поэтому читаем
// страницами в стабильном порядке (название, затем id) до пустой страницы; повтор строки — по id.
export function listProjectCards(projectId: string): Promise<Card[]> {
  return readAllPages(
    (from, to) =>
      rows<Card>(
        supabase
          .from('card')
          .select(CARD_SELECT)
          .eq('project_id', projectId)
          .order('name')
          .order('id')
          .range(from, to),
      ),
    (card) => card.id,
  );
}

export function listCardMembers(cardId: string): Promise<CardMember[]> {
  return rows<CardMember>(supabase.from('card_member').select('*').eq('card_id', cardId).order('added_at'));
}

export function listStatusChanges(cardId: string): Promise<StatusChange[]> {
  return rows<StatusChange>(supabase.from('status_change').select('*').eq('card_id', cardId).order('id'));
}

export function listOnHoldChanges(cardId: string): Promise<OnHoldChange[]> {
  return rows<OnHoldChange>(supabase.from('on_hold_change').select('*').eq('card_id', cardId).order('id'));
}

// ---------------------------------------------------------------------------------------------
// Действия
// ---------------------------------------------------------------------------------------------

// Завести карточку верхнего уровня. С пайплайном — объект его типа и ровно отмеченные стадии
// (пустой список — без стадий; null база поняла бы как «стадии по умолчанию», поэтому всегда массив).
export async function createCard(input: {
  laneId: string;
  name: string;
  cardTypeId: string | null;
  pipelineId: string | null;
  cellId: string | null;
  stageTypeIds: string[];
}): Promise<string> {
  const id = await call('card_create', {
    p_lane_id: input.laneId,
    p_name: input.name,
    p_card_type_id: input.pipelineId ? null : input.cardTypeId,
    p_pipeline_id: input.pipelineId,
    p_cell_id: input.cellId,
    p_stage_type_ids: input.stageTypeIds,
  });
  return String(id);
}

export function addStage(parentId: string, cardTypeId: string) {
  return call('card_add_stage', { p_parent_id: parentId, p_card_type_id: cardTypeId });
}

// Пустое название или тема — «оставить как есть».
export function updateCard(cardId: string, name: string | null, laneId: string | null) {
  return call('card_update', { p_card_id: cardId, p_name: name, p_lane_id: laneId });
}

export function setCardCell(cardId: string, cellId: string | null) {
  return call('card_set_cell', { p_card_id: cardId, p_cell_id: cellId });
}

export function setCardAssignee(cardId: string, personId: string | null) {
  return call('card_set_assignee', { p_card_id: cardId, p_person_id: personId });
}

// null — вернуть проверяющего по умолчанию (лида ячейки карточки).
export function setCardReviewer(cardId: string, personId: string | null) {
  return call('card_set_reviewer', { p_card_id: cardId, p_person_id: personId });
}

export function addCardMember(cardId: string, personId: string, kind: CardMemberKind) {
  return call('card_add_member', { p_card_id: cardId, p_person_id: personId, p_kind: kind });
}

export function removeCardMember(cardId: string, personId: string) {
  return call('card_remove_member', { p_card_id: cardId, p_person_id: personId });
}

export function takeCard(cardId: string) {
  return call('card_take', { p_card_id: cardId });
}

export function setCardStatus(cardId: string, statusId: string) {
  return call('card_set_status', { p_card_id: cardId, p_status_id: statusId });
}

// Вернуть в очередь (из работы в первый статус очереди).
export function requeueCard(cardId: string) {
  return call('card_requeue', { p_card_id: cardId });
}

// Перетаскивание на доске: база сама решает, какое это действие, и ставит статус столбца.
export function moveCard(cardId: string, statusId: string) {
  return call('card_move', { p_card_id: cardId, p_status_id: statusId });
}

export function holdCard(cardId: string, reason: string) {
  return call('card_hold', { p_card_id: cardId, p_reason: reason });
}

export function releaseCard(cardId: string, comment: string | null) {
  return call('card_release', { p_card_id: cardId, p_reason: comment });
}

export function archiveCard(cardId: string) {
  return call('card_archive', { p_card_id: cardId });
}

export function unarchiveCard(cardId: string) {
  return call('card_unarchive', { p_card_id: cardId });
}

// PM проекта: только Founder, только веб. null — снять.
export function setProjectPm(projectId: string, personId: string | null) {
  return call('project_set_pm', { p_project_id: projectId, p_person_id: personId });
}
