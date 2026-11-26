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
// ключу. name_ru и description_ru — прежние имена столбцов, пока ветка не слита (см. labels.ts).
export type Role = {
  key: string;
  name?: string;
  name_ru?: string;
  is_cell_role: boolean;
  bot_allowed: boolean;
  web_allowed: boolean;
  position: number;
};

export type Permission = {
  key: string;
  name?: string;
  name_ru?: string;
  description?: string;
  description_ru?: string;
  position: number;
};

export type RolePermission = {
  role_key: string;
  permission_key: string;
  enabled: boolean;
};

export type Country = {
  code: string;
  name?: string;
  name_ru?: string;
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
