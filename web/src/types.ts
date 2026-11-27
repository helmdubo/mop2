// Строки таблиц и ответы функций базы в том виде, в каком их отдаёт API.
// Источник истины — миграции в supabase/migrations/. Даты без времени приходят строками 'ГГГГ-ММ-ДД'.

export type WhoAmIPerson = {
  id: string;
  display_name: string;
  status: PersonStatus;
  country_code: string;
  timezone: string;
  today: string;
};

export type WhoAmIRole = {
  role_key: string;
  role_name: string;
  cell_id: string | null;
  cell_name: string | null;
  valid_from: string;
  valid_to: string | null;
};

export type WhoAmI = {
  via: 'web' | 'bot' | null;
  person: WhoAmIPerson | null;
  roles: WhoAmIRole[];
  permissions: string[];
  is_staff: boolean;
  is_founder: boolean;
  web_access: boolean;
};

// Ответ «кто я» человека, которого пустили в веб (человек в MOP найден).
export type StaffMe = WhoAmI & { person: WhoAmIPerson };

// name и description — запасные название и описание по-английски; подпись берётся из словаря по
// ключу (см. labels.ts).
export type Role = {
  key: string;
  name: string;
  is_cell_role: boolean;
  bot_allowed: boolean;
  web_allowed: boolean;
  position: number;
};

export type Permission = {
  key: string;
  name: string;
  description: string;
  position: number;
};

export type RolePermission = {
  role_key: string;
  permission_key: string;
  enabled: boolean;
};

export type Country = {
  code: string;
  name: string;
};

export type CountryTimezone = {
  country_code: string;
  timezone: string;
};

export type PersonStatus = 'employee' | 'former';

export type Person = {
  id: string;
  display_name: string;
  status: PersonStatus;
  country_code: string;
  timezone: string;
  created_at: string;
};

export type PersonContact = {
  person_id: string;
  email: string | null;
  discord_user_id: string | null;
  user_id: string | null;
};

export type Cell = {
  id: string;
  name: string;
  is_archived: boolean;
  created_at: string;
};

export type AssignmentState = 'active' | 'ended' | 'future';

export type RoleAssignment = {
  id: string;
  person_id: string;
  role_key: string;
  cell_id: string | null;
  valid_from: string;
  valid_to: string | null;
  note: string | null;
  created_at: string;
  state: AssignmentState;
};

export type ProjectKind = 'client' | 'internal';

export type Project = {
  id: string;
  name: string;
  kind: ProjectKind;
  is_archived: boolean;
  created_at: string;
  // PM проекта (шаг 2); ставит только Founder функцией project_set_pm.
  pm_person_id?: string | null;
};

export type Lane = {
  id: string;
  project_id: string;
  name: string;
  position: number;
  is_archived: boolean;
  created_at: string;
};

export type StatusCategory = 'queue' | 'work' | 'review' | 'done';

export type Status = {
  id: string;
  name: string;
  category: StatusCategory;
  position: number;
  is_archived: boolean;
  created_at: string;
};

export type CardKind = 'object' | 'stage' | 'task';
export type WorkClass = 'delivery' | 'project_overhead' | 'internal';

export type CardType = {
  id: string;
  name: string;
  kind: CardKind;
  work_class: WorkClass;
  is_billable: boolean;
  is_archived: boolean;
  created_at: string;
};

export type Pipeline = {
  id: string;
  name: string;
  object_card_type_id: string;
  object_kind: 'object';
  is_archived: boolean;
  created_at: string;
};

export type PipelineStage = {
  pipeline_id: string;
  card_type_id: string;
  stage_kind: 'stage';
  position: number;
  is_default: boolean;
};

// Карточка (шаг 2, часть B): объект (parent_id пусто) или стадия. Три последних поля вычисляет
// база (current_reviewer_id, effective_status_id, is_on_board); о невидимой карточке они пустые.
export type Card = {
  id: string;
  project_id: string;
  lane_id: string;
  parent_id: string | null;
  card_type_id: string;
  pipeline_id: string | null;
  name: string;
  cell_id: string | null;
  assignee_id: string | null;
  reviewer_id: string | null;
  status_id: string;
  is_on_hold: boolean;
  is_archived: boolean;
  discord_guild_id: string | null;
  discord_thread_id: string | null;
  created_at: string;
  created_by: string | null;
  current_reviewer_id: string | null;
  effective_status_id: string | null;
  is_on_board: boolean | null;
};

export type CardMemberKind = 'executor' | 'watcher';

export type CardMember = {
  card_id: string;
  person_id: string;
  kind: CardMemberKind;
  added_by: string | null;
  added_at: string;
};

export type StatusChange = {
  id: number;
  card_id: string;
  from_status_id: string | null;
  to_status_id: string;
  actor_person_id: string | null;
  via: ChangeVia;
  at: string;
};

export type OnHoldChange = {
  id: number;
  card_id: string;
  is_on_hold: boolean;
  reason: string | null;
  actor_person_id: string | null;
  via: ChangeVia;
  at: string;
};

export type ChangeAction = 'insert' | 'update' | 'delete';
export type ChangeVia = 'web' | 'bot' | 'system';

export type ChangeLogEntry = {
  id: number;
  at: string;
  actor_person_id: string | null;
  actor_user_id: string | null;
  via: ChangeVia;
  table_name: string;
  row_key: Record<string, unknown>;
  action: ChangeAction;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
};
