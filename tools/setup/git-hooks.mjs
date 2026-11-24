// Включает git-хуки проекта из .githooks (запускается из `npm install` через скрипт prepare).
// Вне git-репозитория и в CI ничего не делает и не падает.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function main() {
  if (process.env.CI) return;
  if (!existsSync(path.join(root, '.githooks'))) return;
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root, stdio: 'ignore' });
  } catch {
    return;
  }
  try {
    execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: root, stdio: 'ignore' });
  } catch (error) {
    console.warn(`Не удалось включить git-хуки (.githooks): ${error.message}`);
  }
}

main();
