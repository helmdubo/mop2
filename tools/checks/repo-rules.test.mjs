// Тесты правил репозитория на временных git-репозиториях. Запуск: npm test
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'repo-rules.mjs');
const OLD = 'supabase/migrations/20261201120000_create_projects.sql';
const temps = [];

// Окружение без GIT_* переменных, чтобы git внутри хука или CI не смотрел в чужой репозиторий.
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

function git(cwd, ...args) {
  return execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd, env: cleanEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

function write(repo, file, content = 'select 1;\n') {
  const full = path.join(repo, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function commitAll(repo, message = 'change') {
  git(repo, 'add', '-A', '-f');
  git(repo, 'commit', '-q', '--allow-empty', '-m', message);
}

// Новый репозиторий: ветка main с .gitattributes, .env.example и, при желании, миграцией.
function makeRepo({ branch = 'main', migration = true } = {}) {
  const repo = mkdtempSync(path.join(tmpdir(), 'mop-repo-rules-'));
  temps.push(repo);
  git(repo, 'init', '-q', '-b', branch);
  git(repo, 'config', 'core.autocrlf', 'false');
  write(repo, '.gitattributes', '* text=auto eol=lf\n');
  write(repo, '.gitignore', 'data/\n.env\n');
  write(repo, '.env.example', 'SUPABASE_URL=\n');
  write(repo, 'supabase/migrations/.gitkeep', '');
  if (migration) write(repo, OLD, 'create table projects (id bigint);\n');
  commitAll(repo, 'init');
  return repo;
}

// Репозиторий с main и origin/main, работа идёт в ветке feature/x.
function makeFeatureRepo({ remote = true } = {}) {
  const repo = makeRepo();
  if (remote) git(repo, 'update-ref', 'refs/remotes/origin/main', 'main');
  git(repo, 'checkout', '-q', '-b', 'feature/x');
  return repo;
}

// REPO_RULES_BASE из окружения (например, в CI на main) в тесты не протекает: задаём явно.
function run(repo, env = {}) {
  const base = { ...cleanEnv };
  delete base.REPO_RULES_BASE;
  const result = spawnSync(process.execPath, [SCRIPT], { cwd: repo, env: { ...base, ...env }, encoding: 'utf8' });
  return { code: result.status, out: `${result.stdout}\n${result.stderr}` };
}

function assertPass(repo, env) {
  const result = run(repo, env);
  assert.equal(result.code, 0, result.out);
  return result;
}

function assertFail(repo, pattern, env) {
  const result = run(repo, env);
  assert.equal(result.code, 1, result.out);
  assert.match(result.out, pattern);
  return result;
}

after(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

describe('файлы с ключами и данные', () => {
  test('проходит: отслеживается только .env.example, .env не в git', () => {
    const repo = makeFeatureRepo();
    write(repo, '.env', 'SECRET=fake\n');
    assertPass(repo);
  });

  test('падает: в индексе .env', () => {
    const repo = makeFeatureRepo();
    write(repo, '.env', 'SECRET=fake\n');
    git(repo, 'add', '-f', '.env');
    assertFail(repo, /ключами[\s\S]*\.env/);
  });

  test('падает: закоммичен вложенный .env.local', () => {
    const repo = makeFeatureRepo();
    write(repo, 'web/.env.local', 'SECRET=fake\n');
    commitAll(repo);
    assertFail(repo, /web\/\.env\.local/);
  });

  test('падает: в git попал файл из data/', () => {
    const repo = makeFeatureRepo();
    write(repo, 'data/export.json', '{}\n');
    git(repo, 'add', '-f', 'data/export.json');
    assertFail(repo, /data\/export\.json/);
  });
});

describe('имена миграций', () => {
  test('проходит: правильное имя новой миграции', () => {
    const repo = makeFeatureRepo();
    write(repo, 'supabase/migrations/20261202090000_add_tasks_table.sql');
    assertPass(repo);
  });

  test('падает: имя без метки времени (даже не добавленное в git)', () => {
    const repo = makeFeatureRepo();
    write(repo, 'supabase/migrations/add_tasks.sql');
    assertFail(repo, /Неверное имя миграции[\s\S]*add_tasks\.sql/);
  });

  test('падает: заглавные буквы и дефис в имени', () => {
    const repo = makeFeatureRepo();
    write(repo, 'supabase/migrations/20261202090000_Add-Tasks.sql');
    git(repo, 'add', '-A');
    assertFail(repo, /Неверное имя миграции/);
  });

  test('падает: две новые миграции с одной меткой времени', () => {
    const repo = makeFeatureRepo();
    write(repo, 'supabase/migrations/20261202090000_add_tasks.sql');
    write(repo, 'supabase/migrations/20261202090000_add_hours.sql');
    assertFail(repo, /одна метка времени 20261202090000/);
  });
});

describe('миграции базовой ветки', () => {
  test('проходит: миграция из main не тронута, файл с CRLF в рабочей папке', () => {
    const repo = makeFeatureRepo();
    write(repo, OLD, 'create table projects (id bigint);\r\n');
    assertPass(repo);
  });

  test('падает: миграция из main изменена в рабочей папке', () => {
    const repo = makeFeatureRepo();
    write(repo, OLD, 'create table projects (id bigint, name text);\n');
    assertFail(repo, /Изменены миграции[\s\S]*рабочая папка[\s\S]*новой миграцией/);
  });

  test('падает: изменение миграции добавлено в индекс', () => {
    const repo = makeFeatureRepo();
    write(repo, OLD, 'create table projects (id bigint, name text);\n');
    git(repo, 'add', OLD);
    assertFail(repo, /Изменены миграции[\s\S]*индекс/);
  });

  test('падает: изменение закоммичено, а рабочая папка возвращена как в main', () => {
    const repo = makeFeatureRepo();
    write(repo, OLD, 'create table projects (id bigint, name text);\n');
    commitAll(repo);
    git(repo, 'checkout', '-q', 'main', '--', OLD);
    assertFail(repo, /Изменены миграции[\s\S]*HEAD/);
  });

  test('падает: миграция из main удалена', () => {
    const repo = makeFeatureRepo();
    unlinkSync(path.join(repo, OLD));
    assertFail(repo, /Удалены или переименованы[\s\S]*create_projects/);
  });

  test('падает: миграция из main переименована', () => {
    const repo = makeFeatureRepo();
    renameSync(path.join(repo, OLD), path.join(repo, 'supabase/migrations/20261203000000_create_projects.sql'));
    git(repo, 'add', '-A');
    assertFail(repo, /Удалены или переименованы/);
  });

  test('проходит: новая миграция позже последней в main', () => {
    const repo = makeFeatureRepo();
    write(repo, 'supabase/migrations/20261202090000_add_tasks.sql');
    commitAll(repo);
    assertPass(repo);
  });

  test('падает: новая миграция раньше последней в main', () => {
    const repo = makeFeatureRepo();
    write(repo, 'supabase/migrations/20261130090000_add_tasks.sql');
    assertFail(repo, /позже 20261201120000/);
  });

  test('падает: без origin/main базой служит локальная main', () => {
    const repo = makeFeatureRepo({ remote: false });
    write(repo, OLD, 'drop table projects;\n');
    assertFail(repo, /уже есть в main:/);
  });

  test('origin/main важнее локальной main', () => {
    const repo = makeFeatureRepo();
    // Локальная main ушла вперёд с другой миграцией, origin/main — нет.
    git(repo, 'checkout', '-q', 'main');
    write(repo, 'supabase/migrations/20261210000000_local_only.sql');
    commitAll(repo);
    git(repo, 'checkout', '-q', 'feature/x');
    write(repo, 'supabase/migrations/20261205000000_add_tasks.sql');
    assertPass(repo);
  });

  test('проходит с предупреждением: ветка отстала от main', () => {
    const repo = makeFeatureRepo();
    git(repo, 'checkout', '-q', 'main');
    write(repo, 'supabase/migrations/20261205000000_add_hours.sql');
    commitAll(repo);
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'main');
    git(repo, 'checkout', '-q', 'feature/x');
    const result = assertPass(repo);
    assert.match(result.out, /ветка отстала/);
  });

  // Ветка отстала, и в неё вливают main: до коммита слияния новой миграции main нет в HEAD, но она
  // есть в индексе и в рабочей папке. Так проверку зовёт хук перед коммитом слияния.
  function mergingMain() {
    const repo = makeFeatureRepo();
    write(repo, 'supabase/migrations/20261206000000_add_tasks.sql');
    commitAll(repo, 'branch work');
    git(repo, 'checkout', '-q', 'main');
    write(repo, 'supabase/migrations/20261205000000_add_hours.sql');
    commitAll(repo, 'main moved on');
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'main');
    git(repo, 'checkout', '-q', 'feature/x');
    git(repo, 'merge', '-q', '--no-ff', '--no-commit', 'main');
    return repo;
  }

  test('проходит: слияние main в отставшую ветку до коммита', () => {
    assertPass(mergingMain());
  });

  test('падает: при слиянии миграцию из main правят в индексе', () => {
    const repo = mergingMain();
    write(repo, 'supabase/migrations/20261205000000_add_hours.sql', 'select 2;\n');
    git(repo, 'add', '-A');
    assertFail(repo, /Изменены миграции[\s\S]*add_hours/);
  });

  // Прямая отправка в main: в CI origin/main совпадает с HEAD, база — коммит до отправки.
  function pushedToMain() {
    const repo = makeRepo();
    const before = git(repo, 'rev-parse', 'HEAD').trim();
    write(repo, OLD, 'create table projects (id bigint, name text);\n');
    commitAll(repo, 'edit old migration on main');
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'main');
    return { repo, before };
  }

  test('падает: REPO_RULES_BASE на предыдущий коммит, правка старой миграции прямо в main', () => {
    const { repo, before } = pushedToMain();
    assertFail(repo, /Изменены миграции[\s\S]*HEAD/, { REPO_RULES_BASE: before });
  });

  test('без REPO_RULES_BASE та же правка в main не видна (база совпадает с HEAD)', () => {
    const { repo } = pushedToMain();
    assertPass(repo);
  });

  test('REPO_RULES_BASE из нулей или пустой — база ищется как обычно', () => {
    for (const value of ['0'.repeat(40), '']) {
      const { repo } = pushedToMain();
      assertPass(repo, { REPO_RULES_BASE: value });
      const feature = makeFeatureRepo();
      write(feature, OLD, 'drop table projects;\n');
      assertFail(feature, /уже есть в origin\/main:/, { REPO_RULES_BASE: value });
    }
  });

  test('проходит с предупреждением: базовой ветки нет', () => {
    const repo = makeRepo({ branch: 'work' });
    write(repo, OLD, 'changed;\n');
    const result = assertPass(repo);
    assert.match(result.out, /Не найдена базовая ветка/);
  });

  test('проходит: репозиторий без коммитов и без миграций', () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'mop-repo-rules-'));
    temps.push(repo);
    git(repo, 'init', '-q', '-b', 'main');
    assertPass(repo);
  });
});
