// Проверка перед действием агента (PreToolUse). Код выхода 2 отменяет действие,
// текст из stderr возвращается агенту.
//
// Что запрещено:
//   1. Править или удалять миграцию, которая уже есть в ветке main.
//   2. Создавать и править файлы с ключами (.env и его варианты, кроме .env.example).
//   3. git push с принудительной перезаписью истории.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const MIGRATIONS = 'supabase/migrations/';

function block(message) {
  process.stderr.write(`Запрещено правилами проекта (см. CLAUDE.md): ${message}\n`);
  process.exit(2);
}

function readInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return null;
  }
}

function toPosix(p) {
  return p.replace(/\\/g, '/');
}

function existsInMain(root, relPath) {
  try {
    execFileSync('git', ['cat-file', '-e', `main:${relPath}`], { cwd: root, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function mainHasMigrations(root) {
  try {
    const out = execFileSync('git', ['ls-tree', '-r', '--name-only', 'main', '--', MIGRATIONS], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\n').some((line) => line.trim().endsWith('.sql'));
  } catch {
    return false;
  }
}

function isSecretsFile(filePath) {
  const base = path.basename(filePath);
  return /^\.env(\..+)?$/.test(base) && base !== '.env.example';
}

const input = readInput();
if (!input) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const tool = input.tool_name;
const args = input.tool_input || {};

if (tool === 'Edit' || tool === 'Write') {
  const filePath = args.file_path || '';
  if (!filePath) process.exit(0);

  if (isSecretsFile(filePath)) {
    block('файлы .env с ключами заполняет только Founder. Образец без значений — .env.example.');
  }

  const rel = toPosix(path.relative(root, path.resolve(root, filePath)));
  if (rel.startsWith(MIGRATIONS) && existsInMain(root, rel)) {
    block(`миграция ${rel} уже в main и не меняется. Исправление оформляется новой миграцией.`);
  }
  process.exit(0);
}

if (tool === 'Bash' || tool === 'PowerShell') {
  const command = String(args.command || '');

  if (/\bgit\b[^|;&\n]*\bpush\b[^|;&\n]*(\s--force\b|\s--force-with-lease\b|\s-f\b|\s\+\S)/.test(command)) {
    block('принудительный git push переписывает историю. Отправляйте обычным git push.');
  }

  const touchesMigrations = /supabase[\\/]+migrations/.test(command);
  const removesOrMoves = /(^|[\s;&|(])(rm|mv|del|rmdir|git\s+rm|git\s+mv|Remove-Item|Move-Item|Rename-Item|ri|rd)\b/i.test(command);
  if (touchesMigrations && removesOrMoves && mainHasMigrations(root)) {
    block('миграции из main не удаляются и не переименовываются. Исправление оформляется новой миграцией.');
  }
}

process.exit(0);
