// Подписи для значений из базы и даты для показа. Подпись берётся из словаря по коду; название
// из базы — только запасное (так подпишутся и будущие роли, которые заведёт Founder).
import { compareText, formatDate, regionName, t, tOr } from './i18n';
import type {
  AssignmentState,
  CardKind,
  Country,
  Permission,
  PersonStatus,
  ProjectKind,
  Role,
  StatusCategory,
  WorkClass,
} from './types';

export { formatDate, formatDateTime } from './i18n';

// Запасное название и описание строки role, permission или country.
// Убрать поддержку `*_ru` после слияния ветки feature/english-interface: до него в тестовой базе
// столбцы ещё называются name_ru и description_ru.
type DatabaseNamed = { name?: string | null; name_ru?: string | null };
type DatabaseDescribed = { description?: string | null; description_ru?: string | null };

export function databaseName(row: DatabaseNamed | undefined, key: string): string {
  return row?.name ?? row?.name_ru ?? key;
}

export function databaseDescription(row: DatabaseDescribed | undefined): string {
  return row?.description ?? row?.description_ru ?? '';
}

// Подпись роли по ключу; fallback — название из базы (например, role_name из «кто я»).
export function roleLabel(key: string, fallback?: string): string {
  return tOr(`role.${key}`, fallback || key);
}

export function roleRowLabel(role: Role): string {
  return roleLabel(role.key, databaseName(role, role.key));
}

export function permissionLabel(key: string, row?: Permission): string {
  return tOr(`permission.${key}.name`, databaseName(row, key));
}

export function permissionDescription(key: string, row?: Permission): string {
  return tOr(`permission.${key}.description`, databaseDescription(row));
}

export function countryLabel(code: string, row?: Country): string {
  return regionName(code) ?? databaseName(row, code);
}

// Страны по показанному названию.
export function sortCountries(countries: readonly Country[]): Country[] {
  return [...countries].sort((a, b) => compareText(countryLabel(a.code, a), countryLabel(b.code, b)));
}

export function personStatusLabel(value: PersonStatus | string): string {
  return tOr(`personStatus.${value}`, value);
}

export function assignmentStateLabel(value: AssignmentState | string): string {
  return tOr(`assignmentState.${value}`, value);
}

export const STATUS_CATEGORIES: readonly StatusCategory[] = ['queue', 'work', 'review', 'done'];

export function statusCategoryLabel(value: StatusCategory | string): string {
  return tOr(`statusCategory.${value}`, value);
}

export const CARD_KINDS: readonly CardKind[] = ['object', 'stage', 'task'];

export function cardKindLabel(value: CardKind | string): string {
  return tOr(`cardKind.${value}`, value);
}

export const WORK_CLASSES: readonly WorkClass[] = ['delivery', 'project_overhead', 'internal'];

export function workClassLabel(value: WorkClass | string): string {
  return tOr(`workClass.${value}`, value);
}

export const PROJECT_KINDS: readonly ProjectKind[] = ['client', 'internal'];

export function projectKindLabel(value: ProjectKind | string): string {
  return tOr(`projectKind.${value}`, value);
}

export function viaLabel(value: string): string {
  return tOr(`via.${value}`, value);
}

export function changeActionLabel(value: string): string {
  return tOr(`changeAction.${value}`, value);
}

// Таблицы, которые пишутся в журнал изменений (порядок — как в фильтре «History»).
export const LOGGED_TABLES: readonly string[] = [
  'person',
  'person_contact',
  'bot_account',
  'cell',
  'role_assignment',
  'role_permission',
  'project',
  'lane',
  'status',
  'card_type',
  'pipeline',
  'pipeline_stage',
];

export function tableLabel(value: string): string {
  return tOr(`table.${value}`, value);
}

export function fieldLabel(value: string): string {
  return tOr(`field.${value}`, value);
}

// Сегодняшняя дата браузера как 'ГГГГ-ММ-ДД' (по местному времени, а не UTC).
export function browserToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

// Сегодняшняя дата 'ГГГГ-ММ-ДД' в часовом поясе человека: по ней база решает, действует ли роль.
// Только значение по умолчанию для поля даты; без пояса — по часам браузера.
export function todayIn(timeZone: string | undefined): string {
  if (!timeZone) return browserToday();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

// Срок роли. valid_to — последний день действия включительно.
export function formatPeriod(validFrom: string, validTo: string | null): string {
  return validTo
    ? t('period.closed', { from: formatDate(validFrom), to: formatDate(validTo) })
    : t('period.open', { from: formatDate(validFrom) });
}
