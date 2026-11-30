// Имена функций базы для карточек и их аргументов — в одном месте, без импортов. Веб не может
// проверить вызов на живой базе до входа, поэтому тест web/test/card-rpc.test.mjs сверяет эту
// таблицу с текстом миграций: опечатка в имени функции или аргумента ломает тест, а не кнопку.
// Источник истины — supabase/migrations/20261127100100_cards.sql.

export const CARD_RPC = {
  card_create: ['p_lane_id', 'p_name', 'p_card_type_id', 'p_pipeline_id', 'p_cell_id', 'p_stage_type_ids'],
  card_add_stage: ['p_parent_id', 'p_card_type_id'],
  card_update: ['p_card_id', 'p_name', 'p_lane_id'],
  card_set_cell: ['p_card_id', 'p_cell_id'],
  card_set_assignee: ['p_card_id', 'p_person_id'],
  card_set_reviewer: ['p_card_id', 'p_person_id'],
  card_add_member: ['p_card_id', 'p_person_id', 'p_kind'],
  card_remove_member: ['p_card_id', 'p_person_id'],
  card_take: ['p_card_id'],
  card_set_status: ['p_card_id', 'p_status_id'],
  card_move: ['p_card_id', 'p_status_id'],
  card_requeue: ['p_card_id'],
  card_hold: ['p_card_id', 'p_reason'],
  card_release: ['p_card_id', 'p_reason'],
  card_archive: ['p_card_id'],
  card_unarchive: ['p_card_id'],
  project_set_pm: ['p_project_id', 'p_person_id'],
} as const;

export type CardRpcName = keyof typeof CARD_RPC;
export type CardRpcArgs<N extends CardRpcName> = Record<(typeof CARD_RPC)[N][number], unknown>;

// Вычисляемые поля карточки: в выборке их надо назвать явно, '*' их не включает.
export const CARD_COMPUTED = ['current_reviewer_id', 'effective_status_id', 'is_on_board'] as const;

export const CARD_SELECT = ['*', ...CARD_COMPUTED].join(', ');
