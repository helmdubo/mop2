// Описания команд для регистрации на одном сервере (src/register.ts).
//
// Только команды с косой чертой. Действий над сообщением (правая кнопка → Apps) нет и быть не
// должно: такое действие любой участник может навести на любое сообщение сервера, и Discord
// передаст боту текст, автора и вложения этого сообщения ещё до проверки категории.

import { InteractionContextType, SlashCommandBuilder, type RESTPostAPIApplicationCommandsJSONBody } from 'discord.js';
import { t } from '../i18n/index.js';
import { LIMITS } from '../probe/forms.js';
import { SHOWING_MAX_BYTES } from '../probe/showing.js';

export const COMMAND = {
  whoami: 'whoami',
  logwork: 'logwork',
  remaining: 'remaining',
  estimate: 'estimate',
  showing: 'showing',
  mentionTest: 'mention-test',
} as const;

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
        o.setName('time').setDescription(t('cmd.logwork.time')).setRequired(true).setMaxLength(LIMITS.logworkTime),
      )
      .addStringOption((o) =>
        o
          .setName('comment')
          .setDescription(t('cmd.logwork.comment'))
          .setRequired(true)
          .setMaxLength(LIMITS.logworkComment),
      )
      .addStringOption((o) =>
        o.setName('date').setDescription(t('cmd.logwork.date')).setRequired(false).setMaxLength(LIMITS.logworkDate),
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
      .setName(COMMAND.showing)
      .setDescription(t('cmd.showing.description'))
      .setContexts(guildOnly)
      .addAttachmentOption((o) =>
        o
          .setName('image')
          .setDescription(t('cmd.showing.image', { mb: SHOWING_MAX_BYTES / (1024 * 1024) }))
          .setRequired(true),
      )
      .addStringOption((o) =>
        o.setName('note').setDescription(t('cmd.showing.note')).setRequired(false).setMaxLength(LIMITS.showingNote),
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName(COMMAND.mentionTest)
      .setDescription(t('cmd.mentionTest.description'))
      .setContexts(guildOnly)
      .toJSON(),
  ];
}
