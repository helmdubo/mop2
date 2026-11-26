// Обработка команд. Порядок для каждой: проверка категории → ответ (или отложенный ответ, если
// нужен запрос в MOP). Все ответы видит только автор команды, кроме /mention-test.
// Расчётов и правил здесь нет; разбор времени и дня в src/probe/ — временная копия для пробы.

import {
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type Interaction,
  type MessageContextMenuCommandInteraction,
  type ModalSubmitInteraction,
  type RepliableInteraction,
} from 'discord.js';
import { isAllowedPlace, type Allowed } from '../guard.js';
import { t, tOptional, type MessageKey } from '../i18n/index.js';
import { logError } from '../log.js';
import type { MopClient } from '../mop/client.js';
import type { Whoami } from '../mop/types.js';
import { isImageAttachment, parseCdnExpiry } from '../probe/cdn.js';
import { localToday, parseWorkDate } from '../probe/date.js';
import { parseDuration, splitMinutes } from '../probe/time.js';
import { COMMAND, FIELD, MARK_SHOWING, MODAL } from './definitions.js';
import { placeOf } from './place.js';

export type Context = { allowed: Allowed; mop: MopClient };

const EPHEMERAL = MessageFlags.Ephemeral;
// В ответах бота никто не упоминается: ни люди, ни роли, ни @everyone.
const NO_MENTIONS = { parse: [] as never[] };

async function sayPrivately(interaction: RepliableInteraction, content: string): Promise<void> {
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply({ content, allowedMentions: NO_MENTIONS });
  } else {
    await interaction.reply({ content, flags: EPHEMERAL, allowedMentions: NO_MENTIONS });
  }
}

export async function handleInteraction(interaction: Interaction, ctx: Context): Promise<void> {
  if (!interaction.isRepliable()) return;
  if (!interaction.isChatInputCommand() && !interaction.isMessageContextMenuCommand() && !interaction.isModalSubmit()) {
    return;
  }

  if (!isAllowedPlace(placeOf(interaction), ctx.allowed)) {
    await sayPrivately(interaction, t('common.refusedOutsideCategory'));
    return;
  }

  const label = interaction.isModalSubmit() ? interaction.customId : interaction.commandName;
  try {
    if (interaction.isChatInputCommand()) await chatCommand(interaction, ctx);
    else if (interaction.isMessageContextMenuCommand()) await markShowing(interaction);
    else await modalSubmit(interaction);
  } catch (error) {
    logError(`command ${label} failed`, error);
    await sayPrivately(interaction, t('common.failed')).catch((e: unknown) => logError('reply failed', e));
  }
}

async function chatCommand(interaction: ChatInputCommandInteraction, ctx: Context) {
  switch (interaction.commandName) {
    case COMMAND.whoami:
      return whoami(interaction, ctx);
    case COMMAND.logwork:
      return logwork(interaction, ctx);
    case COMMAND.remaining:
      return interaction.showModal(remainingModal());
    case COMMAND.estimate:
      return interaction.showModal(estimateModal());
    case COMMAND.mentionTest:
      return mentionTest(interaction);
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------------------------------------
// /whoami
// ---------------------------------------------------------------------------------------------

async function askMop(interaction: RepliableInteraction, ctx: Context): Promise<Whoami | null> {
  try {
    return await ctx.mop.whoami(interaction.user.id);
  } catch (error) {
    logError('whoami request failed', error);
    return null;
  }
}

function roleLabel(role: Whoami['roles'][number]): string {
  const name = tOptional(`role.${role.role_key}`) ?? role.role_name;
  return role.cell_name ? t('role.withCell', { role: name, cell: role.cell_name }) : name;
}

async function whoami(interaction: ChatInputCommandInteraction, ctx: Context) {
  await interaction.deferReply({ flags: EPHEMERAL });
  const me = await askMop(interaction, ctx);
  if (!me) return sayPrivately(interaction, t('common.mopUnavailable'));
  const via = t('whoami.via', { via: me.via });
  if (!me.person) return sayPrivately(interaction, `${t('whoami.unknownAccount')}\n${via}`);
  if (me.roles.length === 0) {
    return sayPrivately(interaction, `${t('whoami.noRights', { name: me.person.display_name })}\n${via}`);
  }
  const roles = me.roles.map(roleLabel).join(', ');
  return sayPrivately(interaction, `${t('whoami.known', { name: me.person.display_name, roles })}\n${via}`);
}

// ---------------------------------------------------------------------------------------------
// /logwork — проба, ничего не сохраняет
// ---------------------------------------------------------------------------------------------

const DURATION_ERROR: Record<string, MessageKey> = {
  format: 'logwork.error.format',
  minutes_over_59: 'logwork.error.minutesOver59',
  zero: 'logwork.error.zero',
  too_long: 'logwork.error.tooLong',
};

function durationText(minutes: number): string {
  const { h, m } = splitMinutes(minutes);
  if (h && m) return t('logwork.duration.hm', { h, m });
  return h ? t('logwork.duration.h', { h }) : t('logwork.duration.m', { m });
}

async function logwork(interaction: ChatInputCommandInteraction, ctx: Context) {
  const duration = parseDuration(interaction.options.getString('time', true));
  if (!duration.ok) {
    return sayPrivately(interaction, t(DURATION_ERROR[duration.reason] ?? 'logwork.error.format'));
  }
  const comment = interaction.options.getString('comment', true).trim();
  if (!comment) return sayPrivately(interaction, t('logwork.error.commentEmpty'));

  // «Сегодня» — по часовому поясу человека из MOP; если MOP его не назвал — по этому компьютеру.
  await interaction.deferReply({ flags: EPHEMERAL });
  const me = await askMop(interaction, ctx);
  const today = me?.person?.today ?? localToday();
  const todayNote = me?.person?.today ? t('logwork.todayFromMop') : t('logwork.todayFromComputer');

  const day = parseWorkDate(interaction.options.getString('date'), today);
  if (!day.ok) {
    return sayPrivately(interaction, t(day.reason === 'future' ? 'logwork.error.dateFuture' : 'logwork.error.dateFormat'));
  }
  const text = t('logwork.understood', {
    duration: durationText(duration.minutes),
    comment,
    date: day.date,
    probe: t('common.probeOnly'),
  });
  return sayPrivately(interaction, `${text}\n${todayNote}`);
}

// ---------------------------------------------------------------------------------------------
// /remaining и /estimate — пробы форм, ничего не сохраняют
// ---------------------------------------------------------------------------------------------

function hoursInput(placeholder: MessageKey): TextInputBuilder {
  return new TextInputBuilder()
    .setCustomId(FIELD.hours)
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(10)
    .setPlaceholder(t(placeholder));
}

export function remainingModal(): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(MODAL.remaining)
    .setTitle(t('remaining.modal.title'))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel(t('remaining.modal.hours'))
        .setTextInputComponent(hoursInput('remaining.modal.hoursPlaceholder')),
    );
}

const COMPLEXITY: { value: string; label: MessageKey }[] = [
  { value: 'simple', label: 'estimate.complexity.simple' },
  { value: 'medium', label: 'estimate.complexity.medium' },
  { value: 'complex', label: 'estimate.complexity.complex' },
];

export function estimateModal(): ModalBuilder {
  const select = new StringSelectMenuBuilder()
    .setCustomId(FIELD.complexity)
    .setRequired(true)
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(COMPLEXITY.map((c) => new StringSelectMenuOptionBuilder().setValue(c.value).setLabel(t(c.label))));
  return new ModalBuilder()
    .setCustomId(MODAL.estimate)
    .setTitle(t('estimate.modal.title'))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel(t('estimate.modal.hours'))
        .setTextInputComponent(hoursInput('estimate.modal.hoursPlaceholder')),
      new LabelBuilder().setLabel(t('estimate.modal.complexity')).setStringSelectMenuComponent(select),
    );
}

async function modalSubmit(interaction: ModalSubmitInteraction) {
  const hours = interaction.fields.getTextInputValue(FIELD.hours).trim();
  const probe = t('common.probeOnly');
  if (interaction.customId === MODAL.remaining) {
    return sayPrivately(interaction, t('remaining.result', { hours, probe }));
  }
  if (interaction.customId === MODAL.estimate) {
    const value = interaction.fields.getStringSelectValues(FIELD.complexity)[0];
    const option = COMPLEXITY.find((c) => c.value === value);
    const complexity = option ? t(option.label) : '—';
    return sayPrivately(interaction, t('estimate.result', { hours, complexity, probe }));
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Mark as showing — проба: есть ли картинка и сколько живёт ссылка. Ссылка не печатается.
// ---------------------------------------------------------------------------------------------

function timeLeft(until: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((until.getTime() - now.getTime()) / 60000));
  return t('markShowing.left', { h: Math.floor(minutes / 60), m: minutes % 60 });
}

async function markShowing(interaction: MessageContextMenuCommandInteraction) {
  if (interaction.commandName !== MARK_SHOWING) return undefined;
  const images = [...interaction.targetMessage.attachments.values()].filter(isImageAttachment);
  if (images.length === 0) return sayPrivately(interaction, t('markShowing.noImage'));

  const now = new Date();
  const lines = [t(images.length === 1 ? 'markShowing.image.one' : 'markShowing.image.other', { count: images.length })];
  images.forEach((image, i) => {
    const until = parseCdnExpiry(image.url);
    lines.push(
      until
        ? t('markShowing.linkValidUntil', { index: i + 1, until: until.toISOString(), left: timeLeft(until, now) })
        : t('markShowing.linkNoExpiry', { index: i + 1 }),
    );
  });
  lines.push(t('common.probeOnly'));
  return sayPrivately(interaction, lines.join('\n'));
}

// ---------------------------------------------------------------------------------------------
// /mention-test — обычное сообщение в том же канале с упоминанием автора команды
// ---------------------------------------------------------------------------------------------

async function mentionTest(interaction: ChatInputCommandInteraction) {
  const channel = interaction.channel;
  if (!channel || !channel.isSendable()) return sayPrivately(interaction, t('mentionTest.cannotPost'));
  await interaction.deferReply({ flags: EPHEMERAL });
  const userId = interaction.user.id;
  await channel.send({
    content: t('mentionTest.message', { mention: `<@${userId}>` }),
    allowedMentions: { users: [userId], parse: [] },
  });
  return sayPrivately(interaction, t('mentionTest.posted'));
}
