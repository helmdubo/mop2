// Перевод ошибок базы и входа на понятный человеку русский. Правил здесь нет: что разрешено,
// решает база, веб только пересказывает её ответ.

export const NO_RIGHTS = 'Нет прав на это действие';

// Ошибка, текст которой уже готов для показа человеку.
export class MopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MopError';
  }
}

type DatabaseError = { code?: string; message?: string };

function hasCyrillic(text: string): boolean {
  return /[а-яё]/i.test(text);
}

// Ошибка ответа базы (PostgREST) → текст для человека.
export function databaseErrorText(error: DatabaseError): string {
  const code = error.code ?? '';
  const message = error.message ?? '';
  if (code === '42501' || /row-level security/i.test(message)) return NO_RIGHTS;
  if (code === '23505') {
    if (message.includes('person_contact_email_key')) return 'Эта почта уже есть у другого человека';
    if (message.includes('person_contact_discord_key')) return 'Этот Discord уже есть у другого человека';
    return 'Такое название уже есть';
  }
  if (code === '23P01') {
    return (
      'Пересекается с другой ролью этого человека или ячейки: человек может быть только в одной ячейке, ' +
      'у ячейки — один лид, одна роль не повторяется в те же даты'
    );
  }
  if (code === '23503') {
    // Изменение типа карточки, на который ссылается пайплайн или его стадия:
    // 'update or delete on table "card_type" violates foreign key constraint ... on table "pipeline_stage"'.
    if (message.includes('table "card_type"') && message.includes('pipeline')) {
      return 'Этот тип стоит в пайплайне: сменить его вид нельзя';
    }
    return 'Ссылка на несуществующую запись (например, часовой пояс не из выбранной страны)';
  }
  if (code === '23514') {
    if (message.includes('person_contact_discord_user_id_check')) return 'Discord ID — от 17 до 20 цифр';
    return hasCyrillic(message) ? message : 'Значение не подходит';
  }
  return `Не получилось: ${message || code || 'неизвестная ошибка'}`;
}

// Ошибка входа (Supabase Auth) → текст для человека.
export function authErrorText(error: DatabaseError): string {
  const message = error.message ?? '';
  if (/invalid login credentials/i.test(message)) return 'Неверная почта или пароль';
  if (/email not confirmed/i.test(message)) return 'Почта не подтверждена';
  return `Не получилось войти: ${message || 'неизвестная ошибка'}`;
}

// Любая пойманная ошибка → текст для показа.
export function errorText(error: unknown): string {
  if (error instanceof MopError) return error.message;
  if (error instanceof Error) return `Не получилось: ${error.message}`;
  return `Не получилось: ${String(error)}`;
}
