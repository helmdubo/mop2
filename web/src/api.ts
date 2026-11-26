// Все запросы веба к базе. Права проверяет база (RLS): здесь только отправка запроса и разбор ответа.
//
// Запрос на изменение, который RLS не пропустил, не даёт ошибки, а меняет 0 строк. Поэтому каждое
// изменение и удаление возвращает изменённые строки, и пустой ответ превращается в «Нет прав».
// Изменения отправляются только явными наборами столбцов: у многих таблиц право на изменение
// выдано не на все столбцы, и лишний столбец база отклонит.
import type { AuthChangeEvent, PostgrestError, Session } from '@supabase/supabase-js';
import { MopError, NO_RIGHTS, authErrorText, databaseErrorText } from './errors';
import { supabase } from './supabase';
import type {
  CardKind,
  CardType,
  Cell,
  ChangeLogEntry,
  Country,
  CountryTimezone,
  Lane,
  Permission,
  Person,
  PersonContact,
  PersonStatus,
  Pipeline,
  PipelineStage,
  Project,
  ProjectKind,
  Role,
  RoleAssignment,
  RolePermission,
  Status,
  StatusCategory,
  WhoAmI,
  WorkClass,
} from './types';

type QueryResult = { data: unknown; error: PostgrestError | null };

async function rows<T>(query: PromiseLike<QueryResult>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new MopError(databaseErrorText(error));
  return (data ?? []) as T[];
}

// Изменение, вставка или удаление: пустой ответ значит, что база не пропустила запрос.
async function changed<T>(query: PromiseLike<QueryResult>): Promise<T[]> {
  const result = await rows<T>(query);
  if (result.length === 0) throw new MopError(NO_RIGHTS);
  return result;
}

async function changedOne<T>(query: PromiseLike<QueryResult>): Promise<T> {
  const [first] = await changed<T>(query);
  if (first === undefined) throw new MopError(NO_RIGHTS);
  return first;
}

// Оставляет в изменении только разрешённые столбцы и только заданные значения.
function only<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Partial<Pick<T, K>> {
  const out: Partial<Pick<T, K>> = {};
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Вход
// ---------------------------------------------------------------------------------------------

export async function getSession(): Promise<Session | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new MopError(authErrorText(error));
  return data.session;
}

export function onAuthChange(callback: (event: AuthChangeEvent, session: Session | null) => void): () => void {
  const { data } = supabase.auth.onAuthStateChange(callback);
  return () => data.subscription.unsubscribe();
}

export async function signInWithGoogle(): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });
  if (error) throw new MopError(authErrorText(error));
}

export async function signInWithPassword(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new MopError(authErrorText(error));
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw new MopError(authErrorText(error));
}

// «Кто я». Вызывается после входа: заодно привязывает вход через Google к человеку MOP.
export async function fetchWhoAmI(): Promise<WhoAmI | null> {
  const { data, error } = await supabase.rpc('whoami');
  if (error) throw new MopError(databaseErrorText(error));
  return (data ?? null) as WhoAmI | null;
}

// ---------------------------------------------------------------------------------------------
// Роли, права, страны
// ---------------------------------------------------------------------------------------------

export function listRoles(): Promise<Role[]> {
  return rows<Role>(supabase.from('role').select('*').order('position'));
}

export function listPermissions(): Promise<Permission[]> {
  return rows<Permission>(supabase.from('permission').select('*').order('position'));
}

export function listRolePermissions(): Promise<RolePermission[]> {
  return rows<RolePermission>(supabase.from('role_permission').select('*'));
}

export function setRolePermission(roleKey: string, permissionKey: string, enabled: boolean): Promise<RolePermission> {
  return changedOne<RolePermission>(
    supabase
      .from('role_permission')
      .update({ enabled })
      .match({ role_key: roleKey, permission_key: permissionKey })
      .select(),
  );
}

export function listCountries(): Promise<Country[]> {
  // Порядок — на клиенте, по показанному названию (labels.ts: sortCountries).
  return rows<Country>(supabase.from('country').select('*'));
}

export function listCountryTimezones(): Promise<CountryTimezone[]> {
  return rows<CountryTimezone>(supabase.from('country_timezone').select('*').order('timezone'));
}

// ---------------------------------------------------------------------------------------------
// Люди, контакты, роли людей
// ---------------------------------------------------------------------------------------------

export function listPersons(): Promise<Person[]> {
  return rows<Person>(supabase.from('person').select('*').order('display_name'));
}

// База отдаёт только те контакты, которые вызывающему разрешено видеть.
export function listContacts(): Promise<PersonContact[]> {
  return rows<PersonContact>(supabase.from('person_contact').select('*'));
}

export type PersonInput = { display_name: string; country_code: string; timezone: string };
export type PersonPatch = Partial<PersonInput & { status: PersonStatus }>;

export function createPerson(input: PersonInput): Promise<Person> {
  return changedOne<Person>(
    supabase
      .from('person')
      .insert({ display_name: input.display_name, country_code: input.country_code, timezone: input.timezone })
      .select(),
  );
}

export function updatePerson(id: string, patch: PersonPatch): Promise<Person> {
  return changedOne<Person>(
    supabase
      .from('person')
      .update(only(patch, ['display_name', 'country_code', 'timezone', 'status'] as const))
      .eq('id', id)
      .select(),
  );
}

export type ContactInput = { email: string | null; discord_user_id: string | null };

export function createContact(personId: string, input: ContactInput): Promise<PersonContact> {
  return changedOne<PersonContact>(
    supabase
      .from('person_contact')
      .insert({ person_id: personId, email: input.email, discord_user_id: input.discord_user_id })
      .select(),
  );
}

export function updateContact(personId: string, input: ContactInput): Promise<PersonContact> {
  return changedOne<PersonContact>(
    supabase
      .from('person_contact')
      .update({ email: input.email, discord_user_id: input.discord_user_id })
      .eq('person_id', personId)
      .select(),
  );
}

export function listAssignments(): Promise<RoleAssignment[]> {
  return rows<RoleAssignment>(
    supabase.from('role_assignment').select('*, state').order('valid_from', { ascending: false }),
  );
}

export type AssignmentInput = {
  person_id: string;
  role_key: string;
  cell_id: string | null;
  valid_from: string;
  valid_to: string | null;
  note: string | null;
};

// Ответ на запись — строка без вычисляемого состояния; состояние приходит при следующем чтении списка.
export function createAssignment(input: AssignmentInput): Promise<Omit<RoleAssignment, 'state'>> {
  return changedOne<Omit<RoleAssignment, 'state'>>(
    supabase
      .from('role_assignment')
      .insert({
        person_id: input.person_id,
        role_key: input.role_key,
        cell_id: input.cell_id,
        valid_from: input.valid_from,
        valid_to: input.valid_to,
        note: input.note,
      })
      .select(),
  );
}

export function setAssignmentEnd(id: string, validTo: string): Promise<Omit<RoleAssignment, 'state'>> {
  return changedOne<Omit<RoleAssignment, 'state'>>(
    supabase.from('role_assignment').update({ valid_to: validTo }).eq('id', id).select(),
  );
}

export async function deleteAssignment(id: string): Promise<void> {
  await changed(supabase.from('role_assignment').delete().eq('id', id).select());
}

// ---------------------------------------------------------------------------------------------
// Ячейки
// ---------------------------------------------------------------------------------------------

export function listCells(): Promise<Cell[]> {
  return rows<Cell>(supabase.from('cell').select('*').order('name'));
}

export function createCell(name: string): Promise<Cell> {
  return changedOne<Cell>(supabase.from('cell').insert({ name }).select());
}

export function updateCell(id: string, patch: { name?: string; is_archived?: boolean }): Promise<Cell> {
  return changedOne<Cell>(
    supabase
      .from('cell')
      .update(only(patch, ['name', 'is_archived'] as const))
      .eq('id', id)
      .select(),
  );
}

// ---------------------------------------------------------------------------------------------
// Статусы
// ---------------------------------------------------------------------------------------------

export function listStatuses(): Promise<Status[]> {
  return rows<Status>(supabase.from('status').select('*').order('position').order('name'));
}

export function createStatus(input: { name: string; category: StatusCategory; position: number }): Promise<Status> {
  return changedOne<Status>(
    supabase
      .from('status')
      .insert({ name: input.name, category: input.category, position: input.position })
      .select(),
  );
}

// Категорию существующего статуса база менять не даёт, поэтому её здесь и нет.
export function updateStatus(
  id: string,
  patch: { name?: string; position?: number; is_archived?: boolean },
): Promise<Status> {
  return changedOne<Status>(
    supabase
      .from('status')
      .update(only(patch, ['name', 'position', 'is_archived'] as const))
      .eq('id', id)
      .select(),
  );
}

// ---------------------------------------------------------------------------------------------
// Типы карточек
// ---------------------------------------------------------------------------------------------

export function listCardTypes(): Promise<CardType[]> {
  return rows<CardType>(supabase.from('card_type').select('*').order('name'));
}

// «Оплачивает клиент» (is_billable) база выводит из вида работы сама.
export function createCardType(input: { name: string; kind: CardKind; work_class: WorkClass }): Promise<CardType> {
  return changedOne<CardType>(
    supabase
      .from('card_type')
      .insert({ name: input.name, kind: input.kind, work_class: input.work_class })
      .select(),
  );
}

export function updateCardType(
  id: string,
  patch: { name?: string; kind?: CardKind; work_class?: WorkClass; is_archived?: boolean },
): Promise<CardType> {
  return changedOne<CardType>(
    supabase
      .from('card_type')
      .update(only(patch, ['name', 'kind', 'work_class', 'is_archived'] as const))
      .eq('id', id)
      .select(),
  );
}

// ---------------------------------------------------------------------------------------------
// Пайплайны и их стадии
// ---------------------------------------------------------------------------------------------

export function listPipelines(): Promise<Pipeline[]> {
  return rows<Pipeline>(supabase.from('pipeline').select('*').order('name'));
}

export function createPipeline(input: { name: string; object_card_type_id: string }): Promise<Pipeline> {
  return changedOne<Pipeline>(
    supabase
      .from('pipeline')
      .insert({ name: input.name, object_card_type_id: input.object_card_type_id })
      .select(),
  );
}

export function updatePipeline(id: string, patch: { name?: string; is_archived?: boolean }): Promise<Pipeline> {
  return changedOne<Pipeline>(
    supabase
      .from('pipeline')
      .update(only(patch, ['name', 'is_archived'] as const))
      .eq('id', id)
      .select(),
  );
}

export function listPipelineStages(): Promise<PipelineStage[]> {
  return rows<PipelineStage>(supabase.from('pipeline_stage').select('*').order('position'));
}

export function addPipelineStage(input: {
  pipeline_id: string;
  card_type_id: string;
  position: number;
  is_default: boolean;
}): Promise<PipelineStage> {
  return changedOne<PipelineStage>(
    supabase
      .from('pipeline_stage')
      .insert({
        pipeline_id: input.pipeline_id,
        card_type_id: input.card_type_id,
        position: input.position,
        is_default: input.is_default,
      })
      .select(),
  );
}

export function updatePipelineStage(
  pipelineId: string,
  cardTypeId: string,
  patch: { position?: number; is_default?: boolean },
): Promise<PipelineStage> {
  return changedOne<PipelineStage>(
    supabase
      .from('pipeline_stage')
      .update(only(patch, ['position', 'is_default'] as const))
      .match({ pipeline_id: pipelineId, card_type_id: cardTypeId })
      .select(),
  );
}

export async function removePipelineStage(pipelineId: string, cardTypeId: string): Promise<void> {
  await changed(
    supabase.from('pipeline_stage').delete().match({ pipeline_id: pipelineId, card_type_id: cardTypeId }).select(),
  );
}

// ---------------------------------------------------------------------------------------------
// Проекты и темы
// ---------------------------------------------------------------------------------------------

export function listProjects(): Promise<Project[]> {
  return rows<Project>(supabase.from('project').select('*').order('name'));
}

export function createProject(input: { name: string; kind: ProjectKind }): Promise<Project> {
  return changedOne<Project>(supabase.from('project').insert({ name: input.name, kind: input.kind }).select());
}

export function updateProject(id: string, patch: { name?: string; is_archived?: boolean }): Promise<Project> {
  return changedOne<Project>(
    supabase
      .from('project')
      .update(only(patch, ['name', 'is_archived'] as const))
      .eq('id', id)
      .select(),
  );
}

export function listLanes(): Promise<Lane[]> {
  return rows<Lane>(supabase.from('lane').select('*').order('position').order('name'));
}

export function createLane(input: { project_id: string; name: string; position: number }): Promise<Lane> {
  return changedOne<Lane>(
    supabase
      .from('lane')
      .insert({ project_id: input.project_id, name: input.name, position: input.position })
      .select(),
  );
}

export function updateLane(
  id: string,
  patch: { name?: string; position?: number; is_archived?: boolean },
): Promise<Lane> {
  return changedOne<Lane>(
    supabase
      .from('lane')
      .update(only(patch, ['name', 'position', 'is_archived'] as const))
      .eq('id', id)
      .select(),
  );
}

// ---------------------------------------------------------------------------------------------
// Журнал изменений (читает только Founder)
// ---------------------------------------------------------------------------------------------

export function listChangeLog(options: { table: string | null; beforeId: number | null; limit: number }) {
  let query = supabase.from('change_log').select('*');
  if (options.table) query = query.eq('table_name', options.table);
  if (options.beforeId !== null) query = query.lt('id', options.beforeId);
  return rows<ChangeLogEntry>(query.order('id', { ascending: false }).limit(options.limit));
}
