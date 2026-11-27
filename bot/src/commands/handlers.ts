// Обработка команд. Первое, что делается с любым взаимодействием — командой, подсказкой, кнопкой,
// формой, — проверка категории. Вне категории бот отвечает на команду, кнопку и форму одной
// строкой, видной только автору, а на подсказку — пустым списком, и больше ничего не читает, не
// скачивает и не пишет в журнал. Тест src/commands/handlers.test.ts ломается, если что-то встанет
// перед проверкой.
//
// Чья запись пробы — решает только автор взаимодействия (interaction.user.id): ни номер в кнопке
// или форме, ни поле команды или формы не называют человека.
//
// Все ответы видит только автор команды; обычные сообщения бот пишет только в /showing и
// /mention-test. Упоминаний нет нигде, кроме /mention-test, где упоминается только автор.
// Расчётов и правил здесь нет: подставные правила проб лежат в src/probe/.

import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
  type AutocompleteInteraction,
  type ButtonInteraction,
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
import { localToday, todayInZone } from '../probe/date.js';
import {
  checkEntry,
  checkTimeAndComment,
  entryChanges,
  type Entry,
  type EntryChange,
  type EntryError,
  type EntryStore,
} from '../probe/entries.js';
import { COMPLEXITY_VALUES, LIMITS, isComplexityValue } from '../probe/forms.js';
import {
  SHOWING_MAX_BYTES,
  checkShowingAttachment,
  downloadShowingImage,
  timeLeft,
  type FetchLike,
} from '../probe/showing.js';
import { clip } from '../probe/suggest.js';
import { formatDuration, splitMinutes } from '../probe/time.js';
import type { ZoneCache } from '../probe/zones.js';
import { dayChoices, entryChoices, type Choice } from '../probe/choices.js';
import { COMMAND, ENTRY_ACTION, FIELD, MODAL, entryCustomId, parseEntryCustomId } from './definitions.js';
import { inertText } from './inert.js';
import { placeOf } from './place.js';

export type { FetchLike };

export type Context = {
  allowed: Allowed;
  mop: MopClient;
  // Записи пробы и пояса людей для подсказок — только в памяти бота.
  entries: EntryStore;
  zones: ZoneCache;
  fetch?: FetchLike;
  now?: () => Date;
};

const EPHEMERAL = MessageFlags.Ephemeral;
// В ответах бота никто не упоминается: ни люди, ни роли, ни @everyone.
export const NO_MENTIONS = { parse: [] as never[] };

type Buttons = ActionRowBuilder<ButtonBuilder>[];

async function sayPrivately(interaction: RepliableInteraction, content: string, components?: Buttons): Promise<void> {
  const extra = components ? { components } : {};
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply({ content, allowedMentions: NO_MENTIONS, ...extra });
  } else {
    await interaction.reply({ content, flags: EPHEMERAL, allowedMentions: NO_MENTIONS, ...extra });
  }
}

export async function handleInteraction(interaction: Interaction, ctx: Context): Promise<void> {
  if (!interaction.isRepliable() && !interaction.isAutocomplete()) return;

  // Проверка категории — до любого чтения команды, её полей, кнопки, формы и канала.
  if (!isAllowedPlace(placeOf(interaction), ctx.allowed)) {
    if (interaction.isAutocomplete()) await interaction.respond([]);
    else await interaction.reply({ content: t('common.refusedOutsideCategory'), flags: EPHEMERAL, allowedMentions: NO_MENTIONS });
    return;
  }

  if (interaction.isAutocomplete()) {
    try {
      await interaction.respond(await suggestions(interaction, ctx));
    } catch (error) {
      logError(`suggestions for ${interaction.commandName} failed`, error);
      if (!interaction.responded) await interaction.respond([]).catch((e: unknown) => logError('reply failed', e));
    }
    return;
  }

  // Действия над сообщением и чужие кнопки бот не обрабатывает.
  if (!interaction.isChatInputCommand() && !interaction.isModalSubmit() && !interaction.isButton()) return;

  const label = interaction.isChatInputCommand() ? interaction.commandName : customIdLabel(interaction.customId);
  try {
    if (interaction.isChatInputCommand()) await chatCommand(interaction, ctx);
    else if (interaction.isButton()) await entryButton(interaction, ctx);
    else await modalSubmit(interaction, ctx);
  } catch (error) {
    logError(`command ${label} failed`, error);
    await sayPrivately(interaction, t('common.failed')).catch((e: unknown) => logError('reply failed', e));
  }
}

// В журнал — только вид кнопки или формы, без номера записи.
function customIdLabel(customId: string): string {
  const entry = parseEntryCustomId(customId);
  if (entry) return ENTRY_ACTION[entry.action];
  return (Object.values(MODAL) as string[]).includes(customId) ? customId : 'other';
}

async function chatCommand(interaction: ChatInputCommandInteraction, ctx: Context) {
  switch (interaction.commandName) {
    case COMMAND.whoami:
      return whoami(interaction, ctx);
    case COMMAND.logwork:
      return logwork(interaction, ctx);
    case COMMAND.logedit:
      return logedit(interaction, ctx);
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

const ENTRY_ERROR: Record<EntryError, MessageKey> = {
  format: 'logwork.error.format',
  minutes_over_59: 'logwork.error.minutesOver59',
  zero: 'logwork.error.zero',
  too_long: 'logwork.error.tooLong',
  comment_empty: 'logwork.error.commentEmpty',
  date_format: 'logwork.error.dateFormat',
  date_future: 'logwork.error.dateFuture',
};

function durationText(minutes: number): string {
  const { h, m } = splitMinutes(minutes);
  if (h && m) return t('logwork.duration.hm', { h, m });
  return h ? t('logwork.duration.h', { h }) : t('logwork.duration.m', { m });
}

function entryLine(entry: Pick<Entry, 'minutes' | 'comment' | 'date'>): string {
  return t('entry.line', { duration: durationText(entry.minutes), comment: entry.comment, date: entry.date });
}

// ТОЛЬКО ДЛЯ ПРОБЫ: «сегодня» — по часовому поясу человека из MOP; если MOP ответил, но дня не
// назвал (человек не найден), — по этому компьютеру. В части C день проверяет база.
// Заодно пояс человека запоминается для подсказок дня.
function todayOf(interaction: RepliableInteraction, me: Whoami, ctx: Context): { today: string; note: string } {
  ctx.zones.remember(interaction.user.id, me.person?.timezone ?? null);
  if (me.person?.today) return { today: me.person.today, note: t('logwork.todayFromMop') };
  return { today: localToday(ctx.now?.()), note: t('logwork.todayFromComputer') };
}

function entryButtons(entry: Entry): Buttons {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(entryCustomId('edit', entry.id))
        .setStyle(ButtonStyle.Secondary)
        .setLabel(t('entry.button.edit')),
      new ButtonBuilder()
        .setCustomId(entryCustomId('void', entry.id))
        .setStyle(ButtonStyle.Danger)
        .setLabel(t('entry.button.void')),
    ),
  ];
}

async function logwork(interaction: ChatInputCommandInteraction, ctx: Context) {
  const time = interaction.options.getString('time', true);
  const comment = interaction.options.getString('comment', true);
  const first = checkTimeAndComment(time, comment);
  if (!first.ok) return sayPrivately(interaction, t(ENTRY_ERROR[first.reason]));

  await interaction.deferReply({ flags: EPHEMERAL });
  const me = await askMop(interaction, ctx);
  if (!me) return sayPrivately(interaction, t('common.mopUnavailable'));
  const { today, note } = todayOf(interaction, me, ctx);

  const check = checkEntry({ time, comment, date: interaction.options.getString('date') }, today);
  if (!check.ok) return sayPrivately(interaction, t(ENTRY_ERROR[check.reason]));

  // Запись пробы — только в памяти бота, у автора взаимодействия.
  const entry = ctx.entries.add(interaction.user.id, check.value);
  const text = t('logwork.understood', { duration: durationText(entry.minutes), comment: entry.comment, date: entry.date, probe: t('common.probeKept') });
  return sayPrivately(interaction, `${text}\n${note}`, entryButtons(entry));
}

// ---------------------------------------------------------------------------------------------
// Подсказки: день работы в /logwork и своя запись в /logedit
// ---------------------------------------------------------------------------------------------

async function suggestions(interaction: AutocompleteInteraction, ctx: Context): Promise<Choice[]> {
  const focused = interaction.options.getFocused(true);
  const typed = String(focused.value);
  if (interaction.commandName === COMMAND.logwork && focused.name === 'date') {
    const today = await todayForSuggestions(interaction, ctx);
    return today ? dayChoices(today, typed) : [];
  }
  if (interaction.commandName === COMMAND.logedit && focused.name === 'entry') {
    return entryChoices(ctx.entries.list(interaction.user.id), typed);
  }
  return [];
}

// «Сегодня» для подсказок — только по поясу человека из MOP. Пока MOP не ответил, подсказок нет:
// дату этого компьютера бот здесь не берёт.
async function todayForSuggestions(interaction: AutocompleteInteraction, ctx: Context): Promise<string | null> {
  const userId = interaction.user.id;
  const zone = await ctx.zones.get(userId, async () => {
    try {
      return (await ctx.mop.whoami(userId)).person?.timezone ?? null;
    } catch (error) {
      logError('whoami request failed', error);
      throw error;
    }
  });
  return zone ? todayInZone(zone, ctx.now?.() ?? new Date()) : null;
}

// ---------------------------------------------------------------------------------------------
// Правка и аннулирование записи пробы: кнопки Edit и Void, /logedit, форма правки
// ---------------------------------------------------------------------------------------------

function textInput(id: string, style: TextInputStyle, max: number, value: string): TextInputBuilder {
  const input = new TextInputBuilder().setCustomId(id).setStyle(style).setMaxLength(max);
  return value ? input.setValue(value) : input;
}

export function entryModal(entry: Entry): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(entryCustomId('form', entry.id))
    .setTitle(t('entry.modal.title'))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel(t('entry.modal.time'))
        .setTextInputComponent(
          textInput(FIELD.time, TextInputStyle.Short, LIMITS.logworkTime, formatDuration(entry.minutes))
            .setRequired(true)
            .setPlaceholder(t('entry.modal.timePlaceholder')),
        ),
      new LabelBuilder()
        .setLabel(t('entry.modal.date'))
        .setTextInputComponent(
          textInput(FIELD.date, TextInputStyle.Short, LIMITS.logworkDate, entry.date)
            .setRequired(false)
            .setPlaceholder(t('entry.modal.datePlaceholder')),
        ),
      new LabelBuilder()
        .setLabel(t('entry.modal.comment'))
        .setTextInputComponent(
          textInput(FIELD.comment, TextInputStyle.Paragraph, LIMITS.logworkComment, entry.comment).setRequired(true),
        ),
    );
}

// Запись автора взаимодействия; чужая и забытая после перезапуска не находятся одинаково.
type Found = { ok: true; entry: Entry } | { ok: false; text: string };

function ownEntry(interaction: RepliableInteraction, ctx: Context, entryId: string): Found {
  const entry = ctx.entries.get(interaction.user.id, entryId);
  if (!entry || entry.ownerId !== interaction.user.id) return { ok: false, text: t('entry.notYours') };
  if (entry.voided) return { ok: false, text: t('entry.alreadyVoided') };
  return { ok: true, entry };
}

async function logedit(interaction: ChatInputCommandInteraction, ctx: Context) {
  if (ctx.entries.list(interaction.user.id).every((e) => e.voided)) {
    return sayPrivately(interaction, t('logedit.nothing', { probe: t('common.probeKept') }));
  }
  const entryId = interaction.options.getString('entry', true);
  // Вписанный текст, а не выбранная подсказка, — тоже «не найдено»: чужая запись не отличается.
  if (!ctx.entries.get(interaction.user.id, entryId)) return sayPrivately(interaction, t('logedit.pickFromList'));
  const found = ownEntry(interaction, ctx, entryId);
  if (!found.ok) return sayPrivately(interaction, found.text);
  // Форма открывается первым ответом, без вопроса в MOP: после отложенного ответа её не открыть.
  return interaction.showModal(entryModal(found.entry));
}

async function entryButton(interaction: ButtonInteraction, ctx: Context) {
  const target = parseEntryCustomId(interaction.customId);
  if (!target || target.action === 'form') return undefined;
  const found = ownEntry(interaction, ctx, target.entryId);
  if (!found.ok) return sayPrivately(interaction, found.text);
  if (target.action === 'edit') return interaction.showModal(entryModal(found.entry));
  const voided = ctx.entries.voidEntry(interaction.user.id, found.entry.id);
  if (!voided) return sayPrivately(interaction, t('entry.alreadyVoided'));
  return sayPrivately(interaction, t('entry.voided', { entry: entryLine(voided), probe: t('common.probeKept') }));
}

// В ответе о правке комментарий укорочен, чтобы «было» и «стало» поместились в одно сообщение.
const COMMENT_IN_CHANGE = 400;

function changeLine(change: EntryChange): string {
  if (change.field === 'minutes') {
    return t('entry.change.minutes', { was: durationText(change.was), became: durationText(change.became) });
  }
  if (change.field === 'date') return t('entry.change.date', { was: change.was, became: change.became });
  return t('entry.change.comment', {
    was: clip(change.was, COMMENT_IN_CHANGE),
    became: clip(change.became, COMMENT_IN_CHANGE),
  });
}

async function entryForm(interaction: ModalSubmitInteraction, ctx: Context, entryId: string) {
  // Сначала — чья запись, до чтения полей формы и вопроса в MOP.
  const found = ownEntry(interaction, ctx, entryId);
  if (!found.ok) return sayPrivately(interaction, found.text);

  const time = interaction.fields.getTextInputValue(FIELD.time);
  const comment = interaction.fields.getTextInputValue(FIELD.comment);
  const date = interaction.fields.getTextInputValue(FIELD.date);
  const first = checkTimeAndComment(time, comment);
  if (!first.ok) return sayPrivately(interaction, t(ENTRY_ERROR[first.reason]));

  await interaction.deferReply({ flags: EPHEMERAL });
  const me = await askMop(interaction, ctx);
  if (!me) return sayPrivately(interaction, t('common.mopUnavailable'));
  const { today } = todayOf(interaction, me, ctx);
  const check = checkEntry({ time, comment, date }, today);
  if (!check.ok) return sayPrivately(interaction, t(ENTRY_ERROR[check.reason]));

  const result = ctx.entries.update(interaction.user.id, found.entry.id, check.value);
  if (!result) return sayPrivately(interaction, t('entry.alreadyVoided'));
  const probe = t('common.probeKept');
  const changes = entryChanges(result.before, result.after);
  if (changes.length === 0) return sayPrivately(interaction, t('entry.unchanged', { probe }));
  return sayPrivately(interaction, t('entry.changed', { changes: changes.map(changeLine).join('\n'), probe }));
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

async function modalSubmit(interaction: ModalSubmitInteraction, ctx: Context) {
  const entry = parseEntryCustomId(interaction.customId);
  if (entry?.action === 'form') return entryForm(interaction, ctx, entry.entryId);
  if (entry) return undefined;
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
