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
  logedit: 'logedit',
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
  time: 'time',
  date: 'date',
  comment: 'comment',
} as const;

// Кнопки под ответом /logwork и форма правки записи. После префикса — номер записи пробы: он
// говорит, какую запись открыть, но не чья она. Чья — решает только автор взаимодействия.
export const ENTRY_ACTION = {
  edit: 'probe:entry-edit:',
  void: 'probe:entry-void:',
  form: 'probe:entry-form:',
} as const;

export type EntryAction = keyof typeof ENTRY_ACTION;

export function entryCustomId(action: EntryAction, entryId: string): string {
  return `${ENTRY_ACTION[action]}${entryId}`;
}

export function parseEntryCustomId(customId: string): { action: EntryAction; entryId: string } | null {
  for (const action of Object.keys(ENTRY_ACTION) as EntryAction[]) {
    const prefix = ENTRY_ACTION[action];
    if (customId.startsWith(prefix) && customId.length > prefix.length) {
      return { action, entryId: customId.slice(prefix.length) };
    }
  }
  return null;
}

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
        o
          .setName('date')
          .setDescription(t('cmd.logwork.date'))
          .setRequired(false)
          .setMaxLength(LIMITS.logworkDate)
          .setAutocomplete(true),
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName(COMMAND.logedit)
      .setDescription(t('cmd.logedit.description'))
      .setContexts(guildOnly)
      .addStringOption((o) =>
        o
          .setName('entry')
          .setDescription(t('cmd.logedit.entry'))
          .setRequired(true)
          .setMaxLength(LIMITS.logeditEntry)
          .setAutocomplete(true),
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
