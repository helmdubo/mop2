// Общая подготовка тестов веба: часовой пояс закрепляется до загрузки модулей (форматы дат
// создаются при загрузке), затем модули берутся из сборки web/.test-build (см. build.mjs).
// Импортировать первым в каждом файле тестов.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Гавайи: UTC−10 круглый год, без перехода на летнее время. Пояс заметно западнее UTC, поэтому
// ошибка «дата посчитана по местному времени, а не по UTC» видна как сдвиг на день назад.
export const PINNED_TIME_ZONE = 'Pacific/Honolulu';
process.env.TZ = PINNED_TIME_ZONE;

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUILD = path.join(ROOT, 'web', '.test-build');

if (!existsSync(path.join(BUILD, 'errors.mjs'))) {
  throw new Error('web/.test-build is missing: run `npm test` (it builds the web modules first)');
}

async function load(name) {
  return import(new URL(`../.test-build/${name}.mjs`, import.meta.url).href);
}

export const errors = await load('errors');
export const labels = await load('labels');
export const order = await load('order');
export const cards = await load('cards');
export const cardRpc = await load('cardRpc');
export const i18n = await load('i18n');
export const { en } = await load('en');

// Пробелы ICU в датах и времени (узкий неразрывный перед AM/PM) зависят от версии Node.
export function plainSpaces(text) {
  return text.replace(/\s/g, ' ');
}
