// Проверка правил репозитория без базы и без внешних зависимостей.
// Запуск: node tools/checks/repo-rules.mjs (из любой папки внутри репозитория).
//
// Правила:
//   1. Git не отслеживает файлы .env и его варианты (кроме .env.example) и ничего под data/.
//   2. Миграции называются supabase/migrations/<14 цифр>_<snake_case>.sql.
//   3. Миграции из базовой ветки (origin/main, иначе main) не изменены, не удалены и не
//      переименованы — ни в рабочей папке, ни в индексе, ни в HEAD. Новая миграция имеет
//      метку времени позже самой поздней миграции базовой ветки.
//
// Код выхода 1 — есть нарушения, 0 — нарушений нет (предупреждения не мешают).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const MIGRATIONS_DIR = 'supabase/migrations/';
const MIGRATION_NAME = /^(\d{14})_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$/;
const BASE_CANDIDATES = ['origin/main', 'main'];

function git(cwd, args, { allowFail = false } = {}) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    if (allowFail) return null;
    throw error;
  }
}

function splitZ(output) {
  return (output || '').split('\0').filter(Boolean);
}

function isSecretsFile(filePath) {
  const base = path.posix.basename(filePath);
  return /^\.env(\..+)?$/.test(base) && base !== '.env.example';
}

function isDataFile(filePath) {
  return filePath === 'data' || filePath.startsWith('data/');
}

function isPlaceholder(filePath) {
  return path.posix.basename(filePath) === '.gitkeep';
}

function migrationVersion(filePath) {
  const match = MIGRATION_NAME.exec(filePath.slice(MIGRATIONS_DIR.length));
  return match ? match[1] : null;
}

// Карта «путь → blob» для дерева коммита, только миграции.
function treeMigrations(root, ref) {
  const out = git(root, ['ls-tree', '-r', '-z', '--full-tree', ref, '--', MIGRATIONS_DIR], { allowFail: true });
  const map = new Map();
  for (const line of splitZ(out)) {
    const [meta, file] = line.split('\t');
    const [, type, blob] = meta.split(' ');
    if (type === 'blob') map.set(file, blob);
  }
  return map;
}

function indexMigrations(root) {
  const map = new Map();
  for (const line of splitZ(git(root, ['ls-files', '-s', '-z', '--', MIGRATIONS_DIR]))) {
    const [meta, file] = line.split('\t');
    const blob = meta.split(' ')[1];
    map.set(file, blob);
  }
  return map;
}

// Хэши файлов рабочей папки с учётом .gitattributes (как git увидит их при git add).
function worktreeMigrations(root, files) {
  const present = files.filter((file) => existsSync(path.join(root, file)));
  const map = new Map();
  if (present.length === 0) return map;
  const hashes = git(root, ['hash-object', '--', ...present]).trim().split(/\r?\n/);
  present.forEach((file, i) => map.set(file, hashes[i]));
  return map;
}

// REPO_RULES_BASE задаёт базу явно (в CI на main — коммит до отправки). Если такого коммита нет
// (пустая строка, нули при первой отправке ветки), ищем базу как обычно.
function resolveBase(root) {
  const explicit = (process.env.REPO_RULES_BASE || '').trim();
  const candidates = explicit ? [explicit, ...BASE_CANDIDATES] : BASE_CANDIDATES;
  for (const ref of candidates) {
    if (git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { allowFail: true })) return ref;
  }
  return null;
}

function hasHead(root) {
  return Boolean(git(root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { allowFail: true }));
}

function checkRepo(cwd = process.cwd()) {
  const errors = [];
  const warnings = [];

  const top = git(cwd, ['rev-parse', '--show-toplevel'], { allowFail: true });
  if (!top) {
    warnings.push('Папка не в git-репозитории: правила репозитория не проверялись.');
    return { errors, warnings };
  }
  const root = top.trim();

  // Правило 1. Ключи и настоящие данные не отслеживаются.
  const tracked = splitZ(git(root, ['ls-files', '-z']));
  const secrets = tracked.filter(isSecretsFile);
  if (secrets.length) {
    errors.push(
      'Git отслеживает файлы с ключами:\n' +
        secrets.map((f) => `  - ${f}`).join('\n') +
        '\n  Ключи в репозиторий не попадают. Уберите файл из git командой `git rm --cached <файл>`, ' +
        'значение не публикуйте. Образец без значений — .env.example; ключи вписывает только Founder.',
    );
  }
  const dataFiles = tracked.filter(isDataFile);
  if (dataFiles.length) {
    errors.push(
      'Git отслеживает файлы из папки data/ (настоящие данные студии):\n' +
        dataFiles.map((f) => `  - ${f}`).join('\n') +
        '\n  Из data/ ничего не коммитится. Уберите файлы из git: `git rm -r --cached data`.',
    );
  }

  // Правило 2. Имена миграций.
  const untracked = splitZ(git(root, ['ls-files', '--others', '--exclude-standard', '-z', '--', MIGRATIONS_DIR]));
  const index = indexMigrations(root);
  const current = [...new Set([...index.keys(), ...untracked])].filter((f) => !isPlaceholder(f));
  const badNames = current.filter((f) => !migrationVersion(f));
  if (badNames.length) {
    errors.push(
      'Неверное имя миграции:\n' +
        badNames.map((f) => `  - ${f}`).join('\n') +
        `\n  Нужно: ${MIGRATIONS_DIR}<14 цифр: ГГГГММДДЧЧММСС>_<имя_латиницей_через_подчёркивание>.sql, ` +
        'например 20261201120000_create_projects.sql. Подпапки в migrations не используются.',
    );
  }
  const byVersion = new Map();
  for (const file of current) {
    const version = migrationVersion(file);
    if (!version) continue;
    byVersion.set(version, [...(byVersion.get(version) || []), file]);
  }
  for (const [version, files] of byVersion) {
    if (files.length > 1) {
      errors.push(
        `У нескольких миграций одна метка времени ${version}:\n` +
          files.map((f) => `  - ${f}`).join('\n') +
          '\n  Метка времени у каждой миграции своя. Переименуйте новую миграцию (ту, которой ещё нет в main).',
      );
    }
  }

  // Правило 3. Миграции базовой ветки неизменны, новые идут после них.
  const base = resolveBase(root);
  if (!base) {
    warnings.push(
      'Не найдена базовая ветка (origin/main или main): проверка неизменности миграций пропущена. ' +
        'Если это клон, выполните `git fetch origin main`.',
    );
    return { errors, warnings };
  }

  const baseMigrations = treeMigrations(root, base);
  for (const file of [...baseMigrations.keys()]) {
    if (isPlaceholder(file)) baseMigrations.delete(file);
  }
  const head = hasHead(root) ? treeMigrations(root, 'HEAD') : new Map();
  const worktree = worktreeMigrations(root, [...baseMigrations.keys()]);

  let mergeBase = null;
  if (hasHead(root)) {
    const out = git(root, ['merge-base', base, 'HEAD'], { allowFail: true });
    if (out) mergeBase = out.trim();
  }
  const forkMigrations = mergeBase ? treeMigrations(root, mergeBase) : new Map();

  const changed = [];
  const removed = [];
  const behind = [];
  for (const [file, blob] of baseMigrations) {
    const states = [
      ['HEAD', head.get(file)],
      ['индекс', index.get(file)],
      ['рабочая папка', worktree.get(file)],
    ];
    const missing = states.filter(([, b]) => !b).map(([where]) => where);
    const differs = states.filter(([, b]) => b && b !== blob).map(([where]) => where);
    if (differs.length) changed.push(`  - ${file} (изменена: ${differs.join(', ')})`);
    if (missing.length) {
      // Слияние main в отставшую ветку, ещё не закоммиченное (так проверку зовёт и хук перед
      // коммитом слияния): миграции нет только в HEAD и в точке ответвления, а в индексе и в рабочей
      // папке она ровно как в main. Ветка догоняет main, а не удаляет миграцию.
      const catchingUp =
        mergeBase && !forkMigrations.has(file) && !head.has(file) && index.get(file) === blob && worktree.get(file) === blob;
      if (catchingUp) continue;
      // Миграции нет ни в ветке, ни в точке ответвления — она появилась в main позже:
      // ветка отстала, а не удалила её.
      if (mergeBase && !forkMigrations.has(file) && !head.has(file) && !index.has(file) && !worktree.has(file)) {
        behind.push(`  - ${file}`);
      } else {
        removed.push(`  - ${file} (нет: ${missing.join(', ')})`);
      }
    }
  }
  const fixHint =
    '\n  Миграцию, которая уже в main, не правят, не удаляют и не переименовывают. Верните её как в main ' +
    `(\`git checkout ${base} -- <файл>\`), а исправление оформите новой миграцией.`;
  if (changed.length) errors.push(`Изменены миграции, которые уже есть в ${base}:\n${changed.join('\n')}${fixHint}`);
  if (removed.length) {
    errors.push(`Удалены или переименованы миграции, которые уже есть в ${base}:\n${removed.join('\n')}${fixHint}`);
  }
  if (behind.length) {
    warnings.push(
      `В ${base} есть миграции, которых нет в этой ветке (ветка отстала):\n${behind.join('\n')}\n` +
        `  Обновите ветку из main (\`git merge ${base}\`) до создания pull request.`,
    );
  }

  const latestBase = [...baseMigrations.keys()]
    .map(migrationVersion)
    .filter(Boolean)
    .sort()
    .at(-1);
  if (latestBase) {
    const newMigrations = [...new Set([...current, ...head.keys()])].filter(
      (f) => !isPlaceholder(f) && !baseMigrations.has(f),
    );
    const tooEarly = newMigrations.filter((f) => {
      const version = migrationVersion(f);
      return version && version <= latestBase;
    });
    if (tooEarly.length) {
      errors.push(
        `Новая миграция должна иметь метку времени позже ${latestBase} (самая поздняя миграция в ${base}):\n` +
          tooEarly.map((f) => `  - ${f}`).join('\n') +
          '\n  Переименуйте новую миграцию, поставив текущие дату и время. Если это переименованная миграция из main, ' +
          'верните старое имя.',
      );
    }
  }

  return { errors, warnings };
}

function main() {
  const { errors, warnings } = checkRepo(process.cwd());
  for (const warning of warnings) process.stderr.write(`Предупреждение: ${warning}\n`);
  if (errors.length) {
    process.stderr.write(`Нарушены правила репозитория (${errors.length}):\n\n${errors.join('\n\n')}\n`);
    process.exit(1);
  }
  process.stdout.write('Правила репозитория: нарушений нет.\n');
}

main();
