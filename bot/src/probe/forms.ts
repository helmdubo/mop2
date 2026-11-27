// ТОЛЬКО ДЛЯ ПРОБЫ (шаг 2, часть A). Подставные правила форм и команд, которые ничего не
// сохраняют. В частях B и C список сложности, пределы полей и проверка комментария живут в базе,
// а этот файл удаляется.

// Список сложности для формы /estimate. Подписи — в словаре по ключу estimate.complexity.<value>.
export const COMPLEXITY_VALUES = ['simple', 'medium', 'complex'] as const;
export type ComplexityValue = (typeof COMPLEXITY_VALUES)[number];

export function isComplexityValue(value: string | undefined): value is ComplexityValue {
  return (COMPLEXITY_VALUES as readonly string[]).includes(value ?? '');
}

// Пределы длины полей команд и форм.
export const LIMITS = {
  hoursField: 10,
  logworkTime: 20,
  logworkComment: 1000,
  // Не только дата: по этому полю человек сужает подсказки («yesterday», «thu 26 nov»).
  logworkDate: 20,
  logeditEntry: 100,
  showingNote: 200,
  authorName: 100,
} as const;

// Комментарий к записи времени обязателен: из одних пробелов он не считается.
export function cleanComment(text: string): string | null {
  const comment = text.trim();
  return comment ? comment : null;
}
