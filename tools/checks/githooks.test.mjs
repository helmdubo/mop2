// Тесты git-хуков из .githooks на временных репозиториях с локальным «сервером» (bare-репозиторием).
// Запуск: npm test
import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, constants, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOKS = path.join(ROOT, '.githooks').replace(/\\/g, '/');
const temps = [];

const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const BASE_ARGS = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false'];

function git(cwd, ...args) {
  return execFileSync('git', [...BASE_ARGS, ...args], { cwd, env: cleanEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function gitTry(cwd, ...args) {
  const result = spawnSync('git', [...BASE_ARGS, ...args], { cwd, env: cleanEnv, encoding: 'utf8' });
  return { code: result.status, out: `${result.stdout}\n${result.stderr}` };
}

function tempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'mop-githooks-'));
  temps.push(dir);
  return dir;
}

function write(repo, file, content = 'x\n') {
  const full = path.join(repo, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function commit(repo, file, content) {
  write(repo, file, content);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--no-verify', '-m', `change ${file}`);
}

// Рабочий репозиторий с подключёнными хуками проекта и «сервером» origin, где уже есть main.
function makeClone() {
  const server = tempDir();
  git(server, 'init', '-q', '--bare', '-b', 'main');
  const repo = tempDir();
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'core.autocrlf', 'false');
  git(repo, 'remote', 'add', 'origin', server);
  commit(repo, 'README.md', 'start\n');
  git(repo, 'push', '-q', '--no-verify', 'origin', 'main');
  git(repo, 'fetch', '-q', 'origin');
  git(repo, 'config', 'core.hooksPath', HOOKS);
  git(repo, 'checkout', '-q', '-b', 'feature/x');
  return { repo, server };
}

after(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

describe('файлы хуков', () => {
  test('исполняемые (на Linux и macOS git пропускает хук без бита исполнения)', { skip: process.platform === 'win32' }, () => {
    for (const hook of ['pre-commit', 'pre-push']) {
      assert.doesNotThrow(
        () => accessSync(path.join(ROOT, '.githooks', hook), constants.X_OK),
        `.githooks/${hook} без бита исполнения: git update-index --chmod=+x .githooks/${hook}`,
      );
    }
  });
});

describe('pre-commit', () => {
  test('проходит: коммит без нарушений', () => {
    const { repo } = makeClone();
    write(repo, 'notes.txt');
    git(repo, 'add', '-A');
    const result = gitTry(repo, 'commit', '-q', '-m', 'ok');
    assert.equal(result.code, 0, result.out);
  });

  test('падает: в коммите файл .env', () => {
    const { repo } = makeClone();
    write(repo, '.env', 'SECRET=fake\n');
    git(repo, 'add', '-A');
    const result = gitTry(repo, 'commit', '-q', '-m', 'bad');
    assert.notEqual(result.code, 0, result.out);
    assert.match(result.out, /ключами/);
  });
});

describe('pre-push', () => {
  test('проходит: новая ветка и её продолжение', () => {
    const { repo } = makeClone();
    commit(repo, 'a.txt');
    let result = gitTry(repo, 'push', '-q', 'origin', 'feature/x');
    assert.equal(result.code, 0, result.out);
    commit(repo, 'b.txt');
    result = gitTry(repo, 'push', '-q', 'origin', 'feature/x');
    assert.equal(result.code, 0, result.out);
  });

  test('падает: отправка в main', () => {
    const { repo } = makeClone();
    commit(repo, 'a.txt');
    const result = gitTry(repo, 'push', '-q', 'origin', 'HEAD:main');
    assert.notEqual(result.code, 0, result.out);
    assert.match(result.out, /отправка в main запрещена/);
  });

  test('падает: удаление main на сервере', () => {
    const { repo } = makeClone();
    const result = gitTry(repo, 'push', '-q', 'origin', ':main');
    assert.notEqual(result.code, 0, result.out);
    assert.match(result.out, /отправка в main запрещена/);
  });

  test('падает: перезапись истории ветки (force push)', () => {
    const { repo } = makeClone();
    commit(repo, 'a.txt');
    git(repo, 'push', '-q', 'origin', 'feature/x');
    git(repo, 'reset', '-q', '--hard', 'HEAD~1');
    commit(repo, 'c.txt');
    const result = gitTry(repo, 'push', '-q', '--force', 'origin', 'feature/x');
    assert.notEqual(result.code, 0, result.out);
    assert.match(result.out, /перезаписала бы историю/);
  });

  test('падает: на сервере коммит, которого нет локально', () => {
    const { repo, server } = makeClone();
    commit(repo, 'a.txt');
    git(repo, 'push', '-q', 'origin', 'feature/x');
    // Кто-то другой дописал ветку на сервере.
    const other = tempDir();
    git(other, 'clone', '-q', '-b', 'feature/x', server, '.');
    commit(other, 'other.txt');
    git(other, 'push', '-q', '--no-verify', 'origin', 'feature/x');
    commit(repo, 'b.txt');
    const result = gitTry(repo, 'push', '-q', '--force', 'origin', 'feature/x');
    assert.notEqual(result.code, 0, result.out);
    assert.match(result.out, /git fetch/);
  });
});
