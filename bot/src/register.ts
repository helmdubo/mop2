// Регистрация команд на одном сервере (DISCORD_GUILD_ID): npm run bot:register.
// Команды сервера обновляются сразу. Глобальные команды бот не регистрирует никогда.
// Повторный запуск заменяет весь набор команд сервера тем, что описан в commands/definitions.ts.

import { REST, Routes, type APIApplication } from 'discord.js';
import { commandDefinitions } from './commands/definitions.js';
import { ConfigError, loadRegisterConfig } from './config.js';
import { logError, logInfo } from './log.js';

async function register(): Promise<void> {
  const config = loadRegisterConfig(process.env);
  const rest = new REST({ version: '10' }).setToken(config.token);
  // Номер приложения берётся по токену, отдельная настройка для него не нужна.
  const app = (await rest.get(Routes.currentApplication())) as APIApplication;
  const commands = commandDefinitions();
  await rest.put(Routes.applicationGuildCommands(app.id, config.guildId), { body: commands });
  logInfo(`registered ${commands.length} commands on the server`);
}

register().catch((error: unknown) => {
  if (error instanceof ConfigError) console.error(error.message);
  else logError('registration failed', error);
  process.exit(1);
});
