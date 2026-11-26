// Разбор миграций как текста для теста договора кодов ошибок (error-contract.test.mjs):
// какие ошибки выбрасывают функции базы и блоки do. Базы не нужно.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const MACHINE_CODE = /^[a-z][a-z0-9_]*$/;

// Убирает комментарии `--` до конца строки, не трогая строки в одинарных кавычках.
export function stripComments(sql) {
  let out = '';
  let inString = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (inString) {
      out += ch;
      if (ch === "'") inString = false;
      continue;
    }
    if (ch === "'") {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    out += ch;
  }
  return out;
}

// Конец оператора: первая `;` вне одинарных кавычек.
function statementEnd(text, from) {
  let inString = false;
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === "'") inString = !inString;
    else if (text[i] === ';' && !inString) return i;
  }
  return text.length;
}

function unquote(literal) {
  return literal.slice(1, -1).replace(/''/g, "'");
}

const RAISE_LEVELS = new Set(['debug', 'log', 'info', 'notice', 'warning', 'exception']);

// Ошибки (уровень exception, он же уровень по умолчанию) в тексте SQL. Сообщение — первая строка
// после raise или `message = '...'` в using; повторный `raise;` пропускается. Сообщение со склейкой
// или format() вернётся как null. hintKeys — ключи jsonb_build_object в `hint = ...`.
export function raisedErrors(text) {
  const found = [];
  const raise = /\braise\b/gi;
  for (let match = raise.exec(text); match; match = raise.exec(text)) {
    const end = statementEnd(text, match.index);
    const statement = text.slice(match.index + match[0].length, end).trim();
    raise.lastIndex = end;
    const firstWord = /^([a-z_]+)/i.exec(statement)?.[1]?.toLowerCase();
    const level = firstWord && RAISE_LEVELS.has(firstWord) ? firstWord : 'exception';
    if (level !== 'exception') continue;
    const rest = firstWord === 'exception' ? statement.slice(firstWord.length).trim() : statement;
    if (rest === '') continue;
    const literal = /^'(?:[^']|'')*'/.exec(rest)?.[0];
    const usingMessage = /\bmessage\s*=\s*('(?:[^']|'')*')/i.exec(rest)?.[1];
    const message = literal ? unquote(literal) : usingMessage ? unquote(usingMessage) : null;
    const errcode = /\berrcode\s*=\s*'(\w+)'/i.exec(rest)?.[1] ?? null;
    const hint = /\bhint\s*=\s*jsonb_build_object\s*\(([\s\S]*?)\)/i.exec(rest)?.[1] ?? '';
    const hintKeys = [...hint.matchAll(/'(\w+)'\s*,/g)].map((m) => m[1]);
    found.push({ message, errcode, hintKeys, statement: `raise ${statement}` });
  }
  return found;
}

// Тела в долларовых кавычках одной миграции: функции и блоки do. Блок do — проверка внутри самой
// миграции: его ошибка останавливает миграцию и до человека не доходит.
export function parseMigration(sql) {
  const text = stripComments(sql);
  const functions = [];
  const doBlocks = [];
  const dollar = /\$(\w*)\$([\s\S]*?)\$\1\$/g;
  let previousEnd = 0;
  for (let match = dollar.exec(text); match; match = dollar.exec(text)) {
    const before = text.slice(previousEnd, match.index);
    const head = before.slice(before.lastIndexOf(';') + 1);
    previousEnd = match.index + match[0].length;
    const fn = /\bcreate\s+(?:or\s+replace\s+)?function\s+([\w."]+)/i.exec(head);
    if (fn) functions.push({ name: fn[1].replace(/"/g, '').toLowerCase(), raises: raisedErrors(match[2]) });
    else if (/\bdo\s*$/i.test(head)) doBlocks.push({ raises: raisedErrors(match[2]) });
  }
  // Все ошибки файла — чтобы тест заметил raise, который не попал ни в функцию, ни в блок do.
  return { functions, doBlocks, allRaises: raisedErrors(text) };
}

// Все миграции по порядку. functions — последнее определение каждой функции (как в базе).
export function readMigrations(dir) {
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const functions = new Map();
  const doBlocks = [];
  let allRaises = 0;
  let attributedRaises = 0;
  for (const file of files) {
    const parsed = parseMigration(readFileSync(path.join(dir, file), 'utf8'));
    for (const fn of parsed.functions) functions.set(fn.name, { file, raises: fn.raises });
    for (const block of parsed.doBlocks) doBlocks.push({ file, raises: block.raises });
    allRaises += parsed.allRaises.length;
    attributedRaises +=
      parsed.functions.reduce((sum, fn) => sum + fn.raises.length, 0) +
      parsed.doBlocks.reduce((sum, block) => sum + block.raises.length, 0);
  }
  return { files, functions, doBlocks, allRaises, attributedRaises };
}
