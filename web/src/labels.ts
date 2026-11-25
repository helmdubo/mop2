// Русские подписи для значений из базы и форматирование дат для показа.
import type {
  AssignmentState,
  CardKind,
  ChangeAction,
  ChangeVia,
  PersonStatus,
  ProjectKind,
  StatusCategory,
  WorkClass,
} from './types';

export const PERSON_STATUS_LABEL: Record<PersonStatus, string> = {
  employee: 'Работает',
  former: 'Больше не работает',
};

export const ASSIGNMENT_STATE_LABEL: Record<AssignmentState, string> = {
  active: 'Действует',
  ended: 'Закончилась',
  future: 'Начнётся',
};

export const STATUS_CATEGORIES: readonly StatusCategory[] = ['queue', 'work', 'review', 'done'];

export const STATUS_CATEGORY_LABEL: Record<StatusCategory, string> = {
  queue: 'Очередь',
  work: 'Работа',
  review: 'Ревью',
  done: 'Готово',
};

export const CARD_KINDS: readonly CardKind[] = ['object', 'stage', 'task'];

export const CARD_KIND_LABEL: Record<CardKind, string> = {
  object: 'Объект',
  stage: 'Стадия',
  task: 'Задача',
};

export const WORK_CLASSES: readonly WorkClass[] = ['delivery', 'project_overhead', 'internal'];

export const WORK_CLASS_LABEL: Record<WorkClass, string> = {
  delivery: 'Delivery — оплачивает клиент',
  project_overhead: 'Накладные проекта',
  internal: 'Внутренняя работа студии',
};

export const PROJECT_KINDS: readonly ProjectKind[] = ['client', 'internal'];

export const PROJECT_KIND_LABEL: Record<ProjectKind, string> = {
  client: 'Клиентский',
  internal: 'Внутренний',
};

export const VIA_LABEL: Record<ChangeVia, string> = {
  web: 'веб',
  bot: 'бот',
  system: 'система',
};

export const ACTION_LABEL: Record<ChangeAction, string> = {
  insert: 'добавлено',
  update: 'изменено',
  delete: 'удалено',
};

// Таблицы, которые пишутся в журнал изменений.
export const TABLE_LABEL: Record<string, string> = {
  person: 'Человек',
  person_contact: 'Контакты',
  bot_account: 'Учётная запись бота',
  cell: 'Ячейка',
  role_assignment: 'Роль человека',
  role_permission: 'Права роли',
  project: 'Проект',
  lane: 'Тема',
  status: 'Статус',
  card_type: 'Тип карточки',
  pipeline: 'Пайплайн',
  pipeline_stage: 'Стадия пайплайна',
};

export const FIELD_LABEL: Record<string, string> = {
  id: 'Код',
  name: 'Название',
  display_name: 'Имя',
  status: 'Статус',
  country_code: 'Страна',
  timezone: 'Часовой пояс',
  email: 'Почта',
  discord_user_id: 'Discord ID',
  user_id: 'Учётная запись входа',
  person_id: 'Человек',
  role_key: 'Роль',
  cell_id: 'Ячейка',
  valid_from: 'Начало',
  valid_to: 'Последний день',
  note: 'Примечание',
  permission_key: 'Действие',
  enabled: 'Включено',
  project_id: 'Проект',
  kind: 'Вид',
  position: 'Порядок',
  is_archived: 'В архиве',
  category: 'Категория',
  work_class: 'Вид работы',
  is_billable: 'Оплачивает клиент',
  object_card_type_id: 'Тип-оболочка',
  object_kind: 'Вид оболочки',
  pipeline_id: 'Пайплайн',
  card_type_id: 'Тип карточки',
  stage_kind: 'Вид стадии',
  is_default: 'По умолчанию',
  created_at: 'Создано',
};

// 'ГГГГ-ММ-ДД' → 'ДД.ММ.ГГГГ'. Дата без времени не проходит через Date, чтобы не сдвинуться на день.
export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

// Момент времени из базы → локальное время браузера.
export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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

// Срок роли: «с 01.12.2026 по 31.12.2026» или «с 01.12.2026, бессрочно».
// valid_to — последний день действия включительно.
export function formatPeriod(validFrom: string, validTo: string | null): string {
  return validTo ? `с ${formatDate(validFrom)} по ${formatDate(validTo)}` : `с ${formatDate(validFrom)}, бессрочно`;
}
