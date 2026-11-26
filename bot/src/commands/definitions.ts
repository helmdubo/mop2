// Описания команд для регистрации на одном сервере (src/register.ts).

import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  SlashCommandBuilder,
  type RESTPostAPIApplicationCommandsJSONBody,
} from 'discord.js';
import { t } from '../i18n/index.js';

export const COMMAND = {
  whoami: 'whoami',
  logwork: 'logwork',
  remaining: 'remaining',
  estimate: 'estimate',
  mentionTest: 'mention-test',
} as const;

// Имя действия над сообщением показывается в меню как есть.
export const MARK_SHOWING = t('cmd.markShowing.name');

export const MODAL = {
  remaining: 'probe:remaining',
  estimate: 'probe:estimate',
} as const;

export const FIELD = {
  hours: 'hours',
  complexity: 'complexity',
} as const;

export function commandDefinitions(): RESTPostAPIApplicationCommandsJSONBody[] {
  const guildOnly = [InteractionContextType.Guild];
  return [
    new SlashCommandBuilder()
      .setName(COMMAND.whoami)
      .setDescription(t('cmd.whoami.description'))
      .setContexts(guildOnly)
      .toJSON(),
    new SlashCommandBuilder()
      .setName(COMMAND.logwork)
      .setDescription(t('cmd.logwork.description'))
      .setContexts(guildOnly)
      .addStringOption((o) =>
        o.setName('time').setDescription(t('cmd.logwork.time')).setRequired(true).setMaxLength(20),
      )
      .addStringOption((o) =>
        o.setName('comment').setDescription(t('cmd.logwork.comment')).setRequired(true).setMaxLength(1000),
      )
      .addStringOption((o) =>
        o.setName('date').setDescription(t('cmd.logwork.date')).setRequired(false).setMaxLength(10),
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName(COMMAND.remaining)
      .setDescription(t('cmd.remaining.description'))
      .setContexts(guildOnly)
      .toJSON(),
    new SlashCommandBuilder()
      .setName(COMMAND.estimate)
      .setDescription(t('cmd.estimate.description'))
      .setContexts(guildOnly)
      .toJSON(),
    new SlashCommandBuilder()
      .setName(COMMAND.mentionTest)
      .setDescription(t('cmd.mentionTest.description'))
      .setContexts(guildOnly)
      .toJSON(),
    new ContextMenuCommandBuilder()
      .setName(MARK_SHOWING)
      .setType(ApplicationCommandType.Message)
      .setContexts(guildOnly)
      .toJSON(),
  ];
}
