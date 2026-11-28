// Ошибки базы и входа → понятный человеку текст из словаря. Правил здесь нет: что разрешено,
// решает база, веб только пересказывает её ответ. Сырой текст базы человеку не показывается.
import { isMessageKey, t } from './i18n';
import { statusCategoryLabel } from './labels';

export const NO_RIGHTS = t('error.noRights');

// Ошибка, текст которой уже готов для показа человеку.
export class MopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MopError';
  }
}

type DatabaseError = { code?: string; message?: string; hint?: string | null };

// Машинный код ошибки, которую база выбрасывает сама (docs/glossary.md, «Коды ошибок базы»).
const MACHINE_CODE = /^[a-z][a-z0-9_]*$/;

// Значение из hint: там строка с JSON-объектом. Не JSON или нет поля — null.
function hintValue(hint: string | null | undefined, field: string): string | null {
  if (!hint) return null;
  try {
    const parsed: unknown = JSON.parse(hint);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const value = (parsed as Record<string, unknown>)[field];
    if (typeof value === 'string' && value !== '') return value;
    if (typeof value === 'number') return String(value);
    return null;
  } catch {
    return null;
  }
}

// Ошибка с машинным кодом базы → текст; null — код не из списка.
function codedErrorText(error: DatabaseError): string | null {
  switch (error.message) {
    case 'last_founder':
      return t('error.db.last_founder');
    case 'timezone_unknown': {
      const timezone = hintValue(error.hint, 'timezone');
      return timezone ? t('error.db.timezone_unknown', { timezone }) : t('error.db.timezone_unknown.bare');
    }
    case 'last_status_in_category': {
      const category = hintValue(error.hint, 'category');
      return category
        ? t('error.db.last_status_in_category', { category: statusCategoryLabel(category) })
        : t('error.db.last_status_in_category.bare');
    }
    case 'status_category_fixed':
      return t('error.db.status_category_fixed');
    case 'change_log_append_only':
      return t('error.db.change_log_append_only');
    default: {
      // Код без подставляемых значений: текст лежит в словаре под error.db.<код>.
      const key = `error.db.${error.message ?? ''}`;
      return MACHINE_CODE.test(error.message ?? '') && isMessageKey(key) ? t(key) : null;
    }
  }
}

// Запрос не дошёл до сервера (нет сети, сервер недоступен): браузер сообщает об этом текстом,
// кода у такой ошибки нет.
const NETWORK_FAILURE = /failed to fetch|networkerror|load failed|network request failed/i;

// Общий текст с кодом в скобках: машинный код, если он есть, иначе SQLSTATE.
function unknownErrorText(error: DatabaseError): string {
  const message = error.message ?? '';
  if (NETWORK_FAILURE.test(message)) return t('error.network');
  const code = MACHINE_CODE.test(message) ? message : error.code;
  return code ? t('error.unknown', { code }) : t('error.unknownNoCode');
}

// Ошибка ответа базы (PostgREST) → текст для человека.
export function databaseErrorText(error: DatabaseError): string {
  const coded = codedErrorText(error);
  if (coded !== null) return coded;

  // Ошибки самого Postgres: по SQLSTATE и имени ограничения.
  const code = error.code ?? '';
  const message = error.message ?? '';
  // PostgREST не нашёл функцию: сайт уже обновили, а миграция ещё не дошла до базы.
  if (code === 'PGRST202') return t('error.notYetAvailable');
  if (code === '42501' || /row-level security/i.test(message)) return NO_RIGHTS;
  if (code === '23505') {
    if (message.includes('person_contact_email_key')) return t('error.duplicateEmail');
    if (message.includes('person_contact_discord_key')) return t('error.duplicateDiscord');
    return t('error.duplicateName');
  }
  if (code === '23P01') return t('error.overlap');
  if (code === '23503') {
    // Изменение типа карточки, на который ссылается пайплайн или его стадия:
    // 'update or delete on table "card_type" violates foreign key constraint ... on table "pipeline_stage"'.
    if (message.includes('table "card_type"') && message.includes('pipeline')) return t('error.cardTypeInPipeline');
    return t('error.missingReference');
  }
  if (code === '23514') {
    if (message.includes('person_contact_discord_user_id_check')) return t('error.discordFormat');
    if (/violates check constraint/i.test(message)) return t('error.invalidValue');
  }
  return unknownErrorText(error);
}

type AuthError = { code?: string; message?: string; status?: number };

// Ошибка входа (Supabase Auth) → текст для человека.
export function authErrorText(error: AuthError): string {
  const message = error.message ?? '';
  if (/invalid login credentials/i.test(message)) return t('error.auth.invalidCredentials');
  if (/email not confirmed/i.test(message)) return t('error.auth.emailNotConfirmed');
  const code = error.code ?? (error.status ? String(error.status) : '');
  return code ? t('error.auth.failed', { code }) : t('error.auth.failedNoCode');
}

// Любая пойманная ошибка → текст для показа.
export function errorText(error: unknown): string {
  if (error instanceof MopError) return error.message;
  if (error instanceof Error && error.name && error.name !== 'Error') return t('error.unknown', { code: error.name });
  return t('error.unknownNoCode');
}
