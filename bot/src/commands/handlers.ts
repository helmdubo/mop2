// Обработка команд. Первое, что делается с любым взаимодействием, на которое можно ответить, —
// проверка категории. Вне категории бот отвечает одной строкой, видной только автору, и больше
// ничего не читает, не скачивает и не пишет в журнал. Тест src/commands/handlers.test.ts ломается,
// если что-то встанет перед проверкой.
//
// Все ответы видит только автор команды; обычные сообщения бот пишет только в /showing и
// /mention-test. Упоминаний нет нигде, кроме /mention-test, где упоминается только автор.
// Расчётов и правил здесь нет: подставные правила проб лежат в src/probe/.

import {
  AttachmentBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type Interaction,
  type ModalSubmitInteraction,
  type RepliableInteraction,
} from 'discord.js';
import { isAllowedPlace, type Allowed } from '../guard.js';
import { t, tOptional, type MessageKey } from '../i18n/index.js';
import { logError } from '../log.js';
import type { MopClient } from '../mop/client.js';
import type { Whoami } from '../mop/types.js';
import { parseCdnExpiry } from '../probe/cdn.js';
import { localToday, parseWorkDate } from '../probe/date.js';
import { COMPLEXITY_VALUES, LIMITS, cleanComment, isComplexityValue } from '../probe/forms.js';
import {
  SHOWING_MAX_BYTES,
  checkShowingAttachment,
  downloadShowingImage,
  timeLeft,
  type FetchLike,
} from '../probe/showing.js';
import { parseDuration, splitMinutes } from '../probe/time.js';
import { COMMAND, FIELD, MODAL } from './definitions.js';
import { inertText } from './inert.js';
import { placeOf } from './place.js';

export type { FetchLike };

export type Context = { allowed: Allowed; mop: MopClient; fetch?: FetchLike };

const EPHEMERAL = MessageFlags.Ephemeral;
// В ответах бота никто не упоминается: ни люди, ни роли, ни @everyone.
export const NO_MENTIONS = { parse: [] as never[] };

async function sayPrivately(interaction: RepliableInteraction, content: string): Promise<void> {
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply({ content, allowedMentions: NO_MENTIONS });
  } else {
    await interaction.reply({ content, flags: EPHEMERAL, allowedMentions: NO_MENTIONS });
  }
}

export async function handleInteraction(interaction: Interaction, ctx: Context): Promise<void> {
  if (!interaction.isRepliable()) return;

  // Проверка категории — до любого чтения команды, её полей и канала.
  if (!isAllowedPlace(placeOf(interaction), ctx.allowed)) {
    await interaction.reply({ content: t('common.refusedOutsideCategory'), flags: EPHEMERAL, allowedMentions: NO_MENTIONS });
    return;
  }

  // Другие виды взаимодействий (кнопки, действия над сообщением) бот не обрабатывает.
  if (!interaction.isChatInputCommand() && !interaction.isModalSubmit()) return;

  const label = interaction.isModalSubmit() ? interaction.customId : interaction.commandName;
  try {
    if (interaction.isChatInputCommand()) await chatCommand(interaction, ctx);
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
    case COMMAND.showing:
      return showing(interaction, ctx);
    case COMMAND.mentionTest:
      return mentionTest(interaction);
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------------------------------------
// /whoami
// ---------------------------------------------------------------------------------------------

// Запрос в MOP всегда от имени автора взаимодействия: никакое поле команды или формы сюда не идёт.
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
  const comment = cleanComment(interaction.options.getString('comment', true));
  if (!comment) return sayPrivately(interaction, t('logwork.error.commentEmpty'));

  await interaction.deferReply({ flags: EPHEMERAL });
  const me = await askMop(interaction, ctx);
  if (!me) return sayPrivately(interaction, t('common.mopUnavailable'));
  // ТОЛЬКО ДЛЯ ПРОБЫ: «сегодня» — по часовому поясу человека из MOP; если MOP ответил, но дня не
  // назвал (человек не найден), — по этому компьютеру. В части C день проверяет база.
  const today = me.person?.today ?? localToday();
  const todayNote = me.person?.today ? t('logwork.todayFromMop') : t('logwork.todayFromComputer');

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
    .setMaxLength(LIMITS.hoursField)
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

const complexityLabel = (value: (typeof COMPLEXITY_VALUES)[number]): MessageKey => `estimate.complexity.${value}`;

export function estimateModal(): ModalBuilder {
  const select = new StringSelectMenuBuilder()
    .setCustomId(FIELD.complexity)
    .setRequired(true)
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(
      COMPLEXITY_VALUES.map((value) =>
        new StringSelectMenuOptionBuilder().setValue(value).setLabel(t(complexityLabel(value))),
      ),
    );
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
    const complexity = isComplexityValue(value) ? t(complexityLabel(value)) : '—';
    return sayPrivately(interaction, t('estimate.result', { hours, complexity, probe }));
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// /showing — проба: бот выкладывает в этом же канале своё сообщение с копией картинки и говорит
// автору, сколько живёт ссылка на эту копию. Ссылки не печатаются и не пишутся в журнал.
// ---------------------------------------------------------------------------------------------

const MB = 1024 * 1024;

async function showing(interaction: ChatInputCommandInteraction, ctx: Context) {
  await interaction.deferReply({ flags: EPHEMERAL });

  // Сначала MOP: кто это. Неизвестному или безправному аккаунту — те же ответы, что у /whoami,
  // и ничего не скачивается и не публикуется.
  const me = await askMop(interaction, ctx);
  if (!me) return sayPrivately(interaction, t('common.mopUnavailable'));
  if (!me.person) return sayPrivately(interaction, t('whoami.unknownAccount'));
  if (me.roles.length === 0) {
    return sayPrivately(interaction, t('whoami.noRights', { name: me.person.display_name }));
  }

  const image = interaction.options.getAttachment('image', true);
  const check = checkShowingAttachment({ contentType: image.contentType, size: image.size });
  const mb = SHOWING_MAX_BYTES / MB;
  if (!check.ok) {
    return sayPrivately(interaction, check.reason === 'too_large' ? t('showing.tooLarge', { mb }) : t('showing.notImage'));
  }
  const channel = interaction.channel;
  if (!channel || !channel.isSendable()) return sayPrivately(interaction, t('showing.cannotPost'));

  // Своя копия картинки: позже бот сможет перечитать своё сообщение за свежей ссылкой.
  const bytes = await downloadShowingImage(ctx.fetch ?? fetch, image.url);
  if (bytes === 'too_large') return sayPrivately(interaction, t('showing.tooLarge', { mb }));

  // Автор называется именем из MOP; подпись — его текст, показанный без оформления, отдельной
  // цитатой под строкой бота. Превью ссылок в этом сообщении выключены.
  const author = inertText(me.person.display_name, LIMITS.authorName);
  const rawNote = interaction.options.getString('note');
  const note = rawNote ? inertText(rawNote, LIMITS.showingNote) : '';
  const lines = [t('showing.caption', { author })];
  if (note) lines.push(t('showing.note', { author, note }));
  const posted = await channel.send({
    content: lines.join('\n'),
    files: [new AttachmentBuilder(bytes, { name: check.fileName })],
    allowedMentions: NO_MENTIONS,
    flags: MessageFlags.SuppressEmbeds,
  });

  const copy = [...posted.attachments.values()][0];
  const until = copy ? parseCdnExpiry(copy.url) : null;
  if (!until) return sayPrivately(interaction, t('showing.linkNoExpiry'));
  const { h, m } = timeLeft(until, new Date());
  return sayPrivately(interaction, t('showing.linkValidUntil', { until: until.toISOString(), h, m }));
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
