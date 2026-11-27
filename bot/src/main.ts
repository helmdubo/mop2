// Запуск бота: npm run bot:start (настройки — в .env в корне репозитория).
// Намерение шлюза одно — Guilds: без особых доступов, без содержимого сообщений и списка участников.

import { Client, Events, GatewayIntentBits } from 'discord.js';
import { handleInteraction } from './commands/handlers.js';
import { ConfigError, loadBotConfig } from './config.js';
import { logError, logInfo } from './log.js';
import { createMopClient } from './mop/client.js';
import { createEntryStore } from './probe/entries.js';
import { createZoneCache } from './probe/zones.js';

async function main(): Promise<void> {
  const config = loadBotConfig(process.env);
  const mop = createMopClient(config.mop);
  await mop.signIn();
  logInfo('signed in to MOP as the bot account');

  // Упоминаний по умолчанию нет ни в одном сообщении бота; /mention-test разрешает одно явно.
  const client = new Client({ intents: [GatewayIntentBits.Guilds], allowedMentions: { parse: [] } });
  const allowed = { guildId: config.discord.guildId, categoryId: config.discord.categoryId };
  // Записи проб и пояса людей для подсказок — только в памяти, до перезапуска бота.
  const ctx = { allowed, mop, entries: createEntryStore(), zones: createZoneCache() };

  client.once(Events.ClientReady, () => logInfo('connected to Discord'));
  client.on(Events.InteractionCreate, (interaction) => {
    handleInteraction(interaction, ctx).catch((error: unknown) => logError('interaction failed', error));
  });
  client.on(Events.Error, (error) => logError('Discord client error', error));

  const stop = () => {
    logInfo('stopping');
    void client.destroy();
    void mop.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  await client.login(config.discord.token);
}

process.on('unhandledRejection', (error) => logError('unhandled rejection', error));

main().catch((error: unknown) => {
  if (error instanceof ConfigError) console.error(error.message);
  else logError('bot did not start', error);
  process.exit(1);
});
