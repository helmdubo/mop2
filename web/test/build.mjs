// Сборка чистых модулей веба (без DOM) для тестов `node --test`: исходники на TypeScript
// с импортами без расширений, Node сам их не загрузит. Собирает Vite из уже установленных
// пакетов в папку web/.test-build (не в git, не в web/dist). Запуск: npm test (до тестов).
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(WEB, '.test-build');

// Модули, которые проверяют тесты. Словарь en нужен отдельно: тест гигиены словаря читает его целиком.
const ENTRIES = {
  errors: 'src/errors.ts',
  labels: 'src/labels.ts',
  order: 'src/order.ts',
  cards: 'src/cards.ts',
  cardRpc: 'src/cardRpc.ts',
  i18n: 'src/i18n/index.ts',
  en: 'src/i18n/en.ts',
};

rmSync(OUT, { recursive: true, force: true });

await build({
  configFile: false,
  root: WEB,
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: OUT,
    emptyOutDir: true,
    minify: false,
    sourcemap: false,
    copyPublicDir: false,
    lib: {
      entry: Object.fromEntries(Object.entries(ENTRIES).map(([name, file]) => [name, path.join(WEB, file)])),
      formats: ['es'],
      fileName: (_format, name) => `${name}.mjs`,
    },
  },
});
