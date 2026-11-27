// Журнал бота: короткие строки в консоль. Объект ошибки целиком не печатается никогда: в ошибках
// discord.js есть адрес запроса с токеном взаимодействия и тело запроса, в ошибке разбора адреса —
// сама ссылка на вложение, в ошибках Supabase — данные запроса. Печатаются только метка, имя и код.
// Токены, пароли, ссылки на вложения и Discord id людей в журнал не попадают.

export function errorSummary(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    const safeCode = typeof code === 'string' || typeof code === 'number' ? String(code) : '';
    // Код из библиотек — короткое слово или число; всё остальное не печатаем.
    const printable = /^[\w.-]{1,40}$/.test(safeCode) ? ` ${safeCode}` : '';
    const name = /^[\w]{1,40}$/.test(error.name) ? error.name : 'Error';
    return `${name}${printable}`;
  }
  return 'non-error value';
}

export function logInfo(message: string): void {
  console.log(`[mop-bot] ${message}`);
}

export function logError(label: string, error?: unknown): void {
  console.error(`[mop-bot] ${label}${error === undefined ? '' : `: ${errorSummary(error)}`}`);
}
