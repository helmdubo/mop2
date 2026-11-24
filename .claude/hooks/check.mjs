// Проверка в конце хода агента (Stop). Если в рабочей папке есть изменения и в корневом
// package.json описан скрипт "check", запускает `npm run check`. При ошибке возвращает
// вывод агенту (код выхода 2), и агент продолжает работу, пока проверки не пройдут.
//
// Пока скрипта "check" нет, ничего не делает.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

let input = {};
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  // Нет входных данных — работаем с настройками по умолчанию.
}

// Агент уже продолжает работу из-за этой проверки: второй раз не останавливаем,
// чтобы не зациклиться.
if (input.stop_hook_active) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const packagePath = path.join(root, 'package.json');
if (!existsSync(packagePath)) process.exit(0);

let scripts = {};
try {
  scripts = JSON.parse(readFileSync(packagePath, 'utf8')).scripts || {};
} catch {
  process.exit(0);
}
if (!scripts.check) process.exit(0);

try {
  const changed = execFileSync('git', ['status', '--porcelain'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (!changed.trim()) process.exit(0);
} catch {
  // Не Git-репозиторий: проверки всё равно запускаем.
}

const result = spawnSync('npm run check', {
  cwd: root,
  shell: true,
  encoding: 'utf8',
  timeout: 9 * 60 * 1000,
});

if (result.status === 0) process.exit(0);

const output = `${result.stdout || ''}\n${result.stderr || ''}`.trim().split('\n');
const tail = output.slice(-80).join('\n');
const reason = result.error ? `не удалось выполнить: ${result.error.message}` : `код выхода ${result.status}`;
process.stderr.write(
  `npm run check не прошёл (${reason}). Исправьте ошибки до завершения хода. ` +
    `Если исправить нельзя, прямо скажите Founder, что проверки не проходят.\n\n${tail}\n`,
);
process.exit(2);
