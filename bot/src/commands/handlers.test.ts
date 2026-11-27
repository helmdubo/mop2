// Тесты обработчика без Discord: взаимодействия — простые объекты, обёрнутые в Proxy, который
// записывает каждое прочитанное свойство. Так видно, что вне категории бот не прочитал ничего,
// кроме того, что нужно для проверки места. Если перед проверкой категории появится обработчик,
// который смотрит на имя команды, её поля, форму или канал, тест «outside the category» упадёт.
//
// Все номера выдуманные.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { MessageFlags, type Interaction } from 'discord.js';
import { t } from '../i18n/index.js';
import type { MopClient } from '../mop/client.js';
import type { Whoami } from '../mop/types.js';
import { createEntryStore, type EntryStore } from '../probe/entries.js';
import { createZoneCache, type ZoneCache } from '../probe/zones.js';
import { COMMAND, MODAL, entryCustomId } from './definitions.js';
import { handleInteraction, type Context, type FetchLike } from './handlers.js';

const GUILD = '100000000000000001';
const OTHER_GUILD = '100000000000000009';
const CATEGORY = '200000000000000001';
const OTHER_CATEGORY = '200000000000000002';
const TEXT_IN = '300000000000000001';
const FORUM_IN = '300000000000000002';
const POST_IN = '300000000000000003';
const TEXT_OUT = '300000000000000004';
const POST_ORPHAN = '300000000000000005';
const UNCACHED_PARENT = '300000000000000006';
const AUTHOR = '400000000000000001';
const SOMEONE_ELSE = '400000000000000002';

// Выдуманная ссылка вида вложений Discord; ex = 0x7fffffff (2038 год).
const CDN_HOST = 'https://cdn.discordapp.com';
const USER_IMAGE_URL = `${CDN_HOST}/ephemeral-attachments/1/2/shot.png?ex=7fffffff&is=1&hm=fake`;
const BOT_COPY_URL = `${CDN_HOST}/attachments/1/3/showing.png?ex=7fffffff&is=1&hm=fake`;

type Place = 'text' | 'post' | 'outsideText' | 'otherGuild' | 'orphanPost' | 'notCached';
type Kind = 'chat' | 'modal' | 'messageMenu' | 'button' | 'autocomplete';

type Recorded = {
  accessed: Set<string>;
  events: { method: string; payload: unknown }[];
  sends: { where: string; payload: Record<string, unknown> }[];
};

type FakeOptions = {
  kind: Kind;
  place: Place;
  commandName?: string;
  customId?: string;
  strings?: Record<string, string | null>;
  attachment?: { url: string; contentType: string | null; size: number };
  fields?: { hours?: string; complexity?: string[]; time?: string; date?: string; comment?: string };
  // Поле подсказки, в котором человек сейчас печатает.
  focused?: { name: string; value: string };
  // Кто нажал: по умолчанию AUTHOR.
  userId?: string;
  showModalThrows?: boolean;
};

function channel(id: string, parentId: string | null, isThread: boolean, rec: Recorded) {
  return {
    id,
    parentId,
    isDMBased: () => false,
    isThread: () => isThread,
    isSendable: () => true,
    send: (payload: Record<string, unknown>) => {
      rec.sends.push({ where: 'channel.send', payload });
      return Promise.resolve({ attachments: new Map([['1', { url: BOT_COPY_URL }]]) });
    },
  };
}

function fakeInteraction(opts: FakeOptions): { interaction: Interaction; rec: Recorded } {
  const rec: Recorded = { accessed: new Set(), events: [], sends: [] };
  const channels = new Map<string, ReturnType<typeof channel>>([
    [TEXT_IN, channel(TEXT_IN, CATEGORY, false, rec)],
    [FORUM_IN, channel(FORUM_IN, CATEGORY, false, rec)],
    [POST_IN, channel(POST_IN, FORUM_IN, true, rec)],
    [TEXT_OUT, channel(TEXT_OUT, OTHER_CATEGORY, false, rec)],
    [POST_ORPHAN, channel(POST_ORPHAN, UNCACHED_PARENT, true, rec)],
  ]);
  const channelId = {
    text: TEXT_IN,
    post: POST_IN,
    outsideText: TEXT_OUT,
    otherGuild: TEXT_IN,
    orphanPost: POST_ORPHAN,
    notCached: TEXT_IN,
  }[opts.place];
  const guildId = opts.place === 'otherGuild' ? OTHER_GUILD : GUILD;
  const state = { deferred: false, replied: false, responded: false };
  const record = (method: string) => (payload: unknown) => {
    rec.events.push({ method, payload });
    if (payload && typeof payload === 'object' && 'content' in payload) {
      rec.sends.push({ where: method, payload: payload as Record<string, unknown> });
    }
    if (method === 'deferReply') state.deferred = true;
    if (method === 'reply') state.replied = true;
    if (method === 'respond') state.responded = true;
    return Promise.resolve();
  };
  const fields: Record<string, string | undefined> = { ...opts.fields, complexity: undefined };

  const base = {
    channelId,
    guildId,
    guild: { channels: { cache: channels } },
    client: { channels: { cache: channels } },
    user: { id: opts.userId ?? AUTHOR },
    member: { id: SOMEONE_ELSE },
    commandName: opts.commandName,
    customId: opts.customId,
    get deferred() {
      return state.deferred;
    },
    get replied() {
      return state.replied;
    },
    get responded() {
      return state.responded;
    },
    get channel() {
      return channels.get(channelId) ?? null;
    },
    targetMessage: { content: 'not for the bot', attachments: new Map() },
    inCachedGuild: () => opts.place !== 'notCached',
    // Как в discord.js: на подсказку отвечают списком (respond), а не сообщением.
    isRepliable: () => opts.kind !== 'autocomplete',
    isAutocomplete: () => opts.kind === 'autocomplete',
    isChatInputCommand: () => opts.kind === 'chat',
    isModalSubmit: () => opts.kind === 'modal',
    isMessageContextMenuCommand: () => opts.kind === 'messageMenu',
    isButton: () => opts.kind === 'button',
    respond: record('respond'),
    reply: record('reply'),
    deferReply: record('deferReply'),
    editReply: record('editReply'),
    followUp: record('followUp'),
    showModal: (modal: unknown) => {
      rec.events.push({ method: 'showModal', payload: modal });
      return opts.showModalThrows ? Promise.reject(new Error('modal failed')) : Promise.resolve();
    },
    options: {
      getString: (name: string, required?: boolean) => {
        const value = opts.strings?.[name] ?? null;
        if (required && value === null) throw new Error(`missing ${name}`);
        return value;
      },
      getAttachment: () => {
        if (!opts.attachment) throw new Error('missing attachment');
        return opts.attachment;
      },
      getFocused: () => {
        if (!opts.focused) throw new Error('nothing focused');
        return { ...opts.focused, type: 3 };
      },
    },
    fields: {
      getTextInputValue: (id: string) => fields[id] ?? '',
      getStringSelectValues: () => opts.fields?.complexity ?? [],
    },
  };

  const proxy = new Proxy(base, {
    get(target, prop, receiver) {
      if (typeof prop === 'string') rec.accessed.add(prop);
      return Reflect.get(target, prop, receiver) as unknown;
    },
  });
  return { interaction: proxy as unknown as Interaction, rec };
}

type MopRecord = { ids: string[] };

function fakeMop(answer: Whoami | Error = knownArtist()): { mop: MopClient; calls: MopRecord } {
  const calls: MopRecord = { ids: [] };
  return {
    calls,
    mop: {
      signIn: () => Promise.reject(new Error('handler must not sign in')),
      whoami: (id) => {
        calls.ids.push(id);
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      },
      close: () => Promise.resolve(),
    },
  };
}

function knownArtist(timezone = 'Europe/Berlin', today = '2026-11-27'): Whoami {
  return {
    via: 'bot',
    person: { display_name: 'Test Artist', today, timezone },
    roles: [{ role_key: 'artist', role_name: 'Artist', cell_name: null }],
  } as unknown as Whoami;
}

// MOP, который не отвечает никогда.
function silentMop(): { mop: MopClient; calls: MopRecord } {
  const calls: MopRecord = { ids: [] };
  return {
    calls,
    mop: {
      signIn: () => Promise.reject(new Error('handler must not sign in')),
      whoami: (id) => {
        calls.ids.push(id);
        return new Promise<Whoami>(() => undefined);
      },
      close: () => Promise.resolve(),
    },
  };
}

function fakeFetch(body: Buffer = Buffer.from('fake-png-bytes')): { fetch: FetchLike; urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    fetch: (url) => {
      urls.push(url);
      return Promise.resolve(new Response(new Uint8Array(body), { status: 200, headers: { 'content-type': 'image/png' } }));
    },
  };
}

// 27 ноября 2026, 12:00 UTC: в Берлине 13:00 того же дня.
const NOW = new Date('2026-11-27T12:00:00Z');

// Память бота: записи проб и пояса. Одна на несколько взаимодействий одного теста.
type Memory = { entries: EntryStore; zones: ZoneCache; zoneCalls: string[] };

function memory(): Memory {
  let n = 0;
  const zoneCalls: string[] = [];
  const cache = createZoneCache({ waitMs: 20, now: () => NOW.getTime() });
  const zones: ZoneCache = {
    get: (userId, load) => {
      zoneCalls.push(`get ${userId}`);
      return cache.get(userId, load);
    },
    remember: (userId, zone) => {
      zoneCalls.push(`remember ${userId}`);
      cache.remember(userId, zone);
    },
  };
  return { entries: createEntryStore({ newId: () => `entry-${++n}` }), zones, zoneCalls };
}

function ctxWith(mop: MopClient, fetchImpl?: FetchLike, mem: Memory = memory()): Context {
  return {
    allowed: { guildId: GUILD, categoryId: CATEGORY },
    mop,
    fetch: fetchImpl,
    entries: mem.entries,
    zones: mem.zones,
    now: () => NOW,
  };
}

// Запись автора, сделанная заранее, прямо в памяти.
function seeded(): Memory {
  const mem = memory();
  mem.entries.add(AUTHOR, { minutes: 210, date: '2026-11-26', comment: 'blockout of the crate' });
  return mem;
}
const SEEDED_ID = 'entry-1';

let logs: string[] = [];
beforeEach(() => {
  logs = [];
  for (const name of ['log', 'error', 'warn', 'info'] as const) {
    mock.method(console, name, (...args: unknown[]) => logs.push(args.map(String).join(' ')));
  }
});
afterEach(() => mock.restoreAll());

const lastContent = (rec: Recorded) => {
  const last = rec.sends.at(-1);
  return last ? String(last.payload.content) : '';
};

// ---------------------------------------------------------------------------------------------
// Вне категории
// ---------------------------------------------------------------------------------------------

// Что можно прочитать до проверки категории: только то, что нужно для определения места.
const GUARD_READS = new Set([
  'isRepliable',
  'isAutocomplete',
  'inCachedGuild',
  'channelId',
  'guild',
  'guildId',
  'client',
  'reply',
  'respond',
]);

const OUTSIDE: Place[] = ['outsideText', 'otherGuild', 'orphanPost', 'notCached'];

const EVERY_INTERACTION: FakeOptions[] = [
  ...Object.values(COMMAND).map((commandName) => ({
    kind: 'chat' as const,
    place: 'text' as const,
    commandName,
    strings: { time: '1h', comment: `<@${SOMEONE_ELSE}>`, note: 'n' },
    attachment: { url: USER_IMAGE_URL, contentType: 'image/png', size: 100 },
  })),
  ...Object.values(MODAL).map((customId) => ({
    kind: 'modal' as const,
    place: 'text' as const,
    customId,
    fields: { hours: '6', complexity: ['simple'] },
  })),
  { kind: 'messageMenu', place: 'text', commandName: 'Mark as showing' },
  { kind: 'button', place: 'text', customId: 'some-button' },
  // Новые пути: подсказки, кнопки под ответом /logwork, форма правки — все по настоящей записи.
  { kind: 'autocomplete', place: 'text', commandName: COMMAND.logwork, focused: { name: 'date', value: '2' } },
  { kind: 'autocomplete', place: 'text', commandName: COMMAND.logedit, focused: { name: 'entry', value: '' } },
  { kind: 'chat', place: 'text', commandName: COMMAND.logedit, strings: { entry: SEEDED_ID } },
  { kind: 'button', place: 'text', customId: entryCustomId('edit', SEEDED_ID) },
  { kind: 'button', place: 'text', customId: entryCustomId('void', SEEDED_ID) },
  {
    kind: 'modal',
    place: 'text',
    customId: entryCustomId('form', SEEDED_ID),
    fields: { time: '2h', date: '2026-11-25', comment: 'changed' },
  },
];

const REFUSAL = {
  method: 'reply',
  payload: { content: t('common.refusedOutsideCategory'), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } },
};

test('outside the category: one ephemeral refusal (an empty list for suggestions) and nothing else, on every path', async () => {
  for (const place of OUTSIDE) {
    for (const base of EVERY_INTERACTION) {
      const what = `${base.kind} ${base.commandName ?? base.customId} at ${place}`;
      const { interaction, rec } = fakeInteraction({ ...base, place });
      const { mop, calls } = fakeMop();
      const net = fakeFetch();
      const mem = seeded();
      await handleInteraction(interaction, ctxWith(mop, net.fetch, mem));

      const expected = base.kind === 'autocomplete' ? { method: 'respond', payload: [] } : REFUSAL;
      assert.deepEqual(rec.events, [expected], what);
      const extra = [...rec.accessed].filter((p) => !GUARD_READS.has(p));
      assert.deepEqual(extra, [], `${what}: read ${extra.join(', ')} before the guard refused`);
      assert.deepEqual(calls.ids, [], `${what}: MOP was called`);
      assert.deepEqual(net.urls, [], `${what}: something was downloaded`);
      assert.deepEqual(logs, [], `${what}: something was logged`);
      assert.deepEqual(mem.zoneCalls, [], `${what}: the time zone memory was touched`);
      assert.deepEqual(
        mem.entries.list(AUTHOR),
        [{ id: SEEDED_ID, ownerId: AUTHOR, minutes: 210, date: '2026-11-26', comment: 'blockout of the crate', voided: false }],
        `${what}: the entry changed`,
      );
    }
  }
});

test('inside the category every listed place is accepted, including a forum post', async () => {
  for (const place of ['text', 'post'] as const) {
    const { interaction, rec } = fakeInteraction({ kind: 'chat', place, commandName: COMMAND.whoami });
    const { mop } = fakeMop();
    await handleInteraction(interaction, ctxWith(mop));
    assert.notEqual(lastContent(rec), t('common.refusedOutsideCategory'), place);
  }
});

test('a message menu action is never read, even inside the category', async () => {
  const { interaction, rec } = fakeInteraction({ kind: 'messageMenu', place: 'text', commandName: 'Mark as showing' });
  const { mop, calls } = fakeMop();
  await handleInteraction(interaction, ctxWith(mop));
  assert.equal(rec.accessed.has('targetMessage'), false);
  assert.deepEqual(rec.events, []);
  assert.deepEqual(calls.ids, []);
});

// ---------------------------------------------------------------------------------------------
// От чьего имени запрос в MOP
// ---------------------------------------------------------------------------------------------

test('MOP is always asked on behalf of the interaction author, never an id from the input', async () => {
  const runs: FakeOptions[] = [
    { kind: 'chat', place: 'text', commandName: COMMAND.whoami },
    { kind: 'chat', place: 'post', commandName: COMMAND.whoami },
    {
      kind: 'chat',
      place: 'text',
      commandName: COMMAND.logwork,
      strings: { time: '1h 40m', comment: `for <@${SOMEONE_ELSE}> ${SOMEONE_ELSE}`, date: null },
    },
    { kind: 'autocomplete', place: 'text', commandName: COMMAND.logwork, focused: { name: 'date', value: SOMEONE_ELSE } },
    {
      kind: 'modal',
      place: 'post',
      customId: entryCustomId('form', SEEDED_ID),
      fields: { time: '2h', date: '', comment: `for <@${SOMEONE_ELSE}> ${SOMEONE_ELSE}` },
    },
  ];
  for (const run of runs) {
    const { interaction } = fakeInteraction(run);
    const { mop, calls } = fakeMop();
    await handleInteraction(interaction, ctxWith(mop, undefined, seeded()));
    assert.deepEqual(calls.ids, [AUTHOR], `${run.kind} ${run.commandName ?? run.customId} at ${run.place}`);
  }
});

// ---------------------------------------------------------------------------------------------
// Чья запись пробы: только автор взаимодействия
// ---------------------------------------------------------------------------------------------

test('only the person who made an entry can open, edit or void it, even with its id in hand', async () => {
  const runs: FakeOptions[] = [
    { kind: 'button', place: 'text', customId: entryCustomId('edit', SEEDED_ID), userId: SOMEONE_ELSE },
    { kind: 'button', place: 'text', customId: entryCustomId('void', SEEDED_ID), userId: SOMEONE_ELSE },
    {
      kind: 'modal',
      place: 'text',
      customId: entryCustomId('form', SEEDED_ID),
      userId: SOMEONE_ELSE,
      fields: { time: '1h', date: '2026-11-20', comment: 'not mine' },
    },
    { kind: 'chat', place: 'text', commandName: COMMAND.logedit, userId: SOMEONE_ELSE, strings: { entry: SEEDED_ID } },
  ];
  for (const run of runs) {
    const what = `${run.kind} ${run.commandName ?? run.customId}`;
    const mem = seeded();
    // У другого человека есть своя запись: иначе /logedit ответил бы «нечего править».
    mem.entries.add(SOMEONE_ELSE, { minutes: 60, date: '2026-11-27', comment: 'own entry' });
    const { interaction, rec } = fakeInteraction(run);
    const { mop, calls } = fakeMop();
    await handleInteraction(interaction, ctxWith(mop, undefined, mem));
    const expected = run.kind === 'chat' ? t('logedit.pickFromList') : t('entry.notYours');
    assert.equal(lastContent(rec), expected, what);
    assert.equal(rec.events.some((e) => e.method === 'showModal'), false, `${what}: a form was opened`);
    assert.equal(rec.accessed.has('fields'), false, `${what}: the form was read`);
    assert.deepEqual(calls.ids, [], `${what}: MOP was called`);
    assert.deepEqual(mem.entries.get(AUTHOR, SEEDED_ID), {
      id: SEEDED_ID,
      ownerId: AUTHOR,
      minutes: 210,
      date: '2026-11-26',
      comment: 'blockout of the crate',
      voided: false,
    });
  }
});

test('suggestions for /logedit list only the caller own entries', async () => {
  const mem = seeded();
  mem.entries.add(SOMEONE_ELSE, { minutes: 60, date: '2026-11-27', comment: 'own entry' });
  const { interaction, rec } = fakeInteraction({
    kind: 'autocomplete',
    place: 'text',
    commandName: COMMAND.logedit,
    focused: { name: 'entry', value: '' },
    userId: SOMEONE_ELSE,
  });
  await handleInteraction(interaction, ctxWith(fakeMop().mop, undefined, mem));
  assert.deepEqual(rec.events, [{ method: 'respond', payload: [{ name: 'Fri 27 Nov · 1h · own entry', value: 'entry-2' }] }]);
});

// ---------------------------------------------------------------------------------------------
// Упоминания
// ---------------------------------------------------------------------------------------------

test('every message the bot sends allows no mentions, except /mention-test, which allows the author only', async () => {
  const runs: { opts: FakeOptions; mop?: Whoami | Error }[] = [
    { opts: { kind: 'chat', place: 'text', commandName: COMMAND.whoami } },
    { opts: { kind: 'chat', place: 'text', commandName: COMMAND.whoami }, mop: new Error('down') },
    { opts: { kind: 'chat', place: 'text', commandName: COMMAND.logwork, strings: { time: '7h30m', comment: 'c' } } },
    { opts: { kind: 'chat', place: 'text', commandName: COMMAND.logwork, strings: { time: '1.5', comment: 'c' } } },
    {
      opts: { kind: 'chat', place: 'text', commandName: COMMAND.logwork, strings: { time: '1h', comment: 'c' } },
      mop: new Error('down'),
    },
    { opts: { kind: 'chat', place: 'text', commandName: COMMAND.remaining, showModalThrows: true } },
    {
      opts: {
        kind: 'chat',
        place: 'post',
        commandName: COMMAND.showing,
        strings: { note: '@everyone look' },
        attachment: { url: USER_IMAGE_URL, contentType: 'image/png', size: 100 },
      },
    },
    {
      opts: {
        kind: 'chat',
        place: 'post',
        commandName: COMMAND.showing,
        attachment: { url: USER_IMAGE_URL, contentType: 'application/pdf', size: 100 },
      },
    },
    { opts: { kind: 'chat', place: 'text', commandName: COMMAND.mentionTest } },
    { opts: { kind: 'modal', place: 'text', customId: MODAL.remaining, fields: { hours: '6' } } },
    { opts: { kind: 'modal', place: 'post', customId: MODAL.estimate, fields: { hours: '12', complexity: ['medium'] } } },
    { opts: { kind: 'button', place: 'text', customId: entryCustomId('void', SEEDED_ID) } },
    { opts: { kind: 'button', place: 'text', customId: entryCustomId('edit', 'entry-404') } },
    {
      opts: {
        kind: 'modal',
        place: 'post',
        customId: entryCustomId('form', SEEDED_ID),
        fields: { time: '4h', date: '', comment: '@everyone <@&500000000000000001>' },
      },
    },
    { opts: { kind: 'chat', place: 'text', commandName: COMMAND.logedit, userId: SOMEONE_ELSE, strings: { entry: 'x' } } },
  ];
  let mentionSends = 0;
  for (const run of runs) {
    const { interaction, rec } = fakeInteraction(run.opts);
    const { mop } = fakeMop(run.mop);
    await handleInteraction(interaction, ctxWith(mop, fakeFetch().fetch, seeded()));
    assert.ok(rec.sends.length > 0, `${run.opts.commandName ?? run.opts.customId} sent nothing`);
    for (const send of rec.sends) {
      const isMentionPost = run.opts.commandName === COMMAND.mentionTest && send.where === 'channel.send';
      if (isMentionPost) mentionSends += 1;
      assert.deepEqual(
        send.payload.allowedMentions,
        isMentionPost ? { users: [AUTHOR], parse: [] } : { parse: [] },
        `${run.opts.commandName ?? run.opts.customId} via ${send.where}`,
      );
    }
  }
  assert.equal(mentionSends, 1);
});

// ---------------------------------------------------------------------------------------------
// Ошибки
// ---------------------------------------------------------------------------------------------

test('a failing MOP call ends in the fixed private text', async () => {
  const runs: Pick<FakeOptions, 'commandName' | 'strings'>[] = [
    { commandName: COMMAND.whoami, strings: {} },
    { commandName: COMMAND.logwork, strings: { time: '1h', comment: 'c' } },
  ];
  for (const run of runs) {
    const { interaction, rec } = fakeInteraction({ kind: 'chat', place: 'text', ...run });
    const { mop } = fakeMop(new Error('network down'));
    await handleInteraction(interaction, ctxWith(mop));
    assert.equal(rec.events[0]?.method, 'deferReply');
    assert.deepEqual(rec.events[0]?.payload, { flags: MessageFlags.Ephemeral });
    assert.equal(lastContent(rec), t('common.mopUnavailable'), run.commandName);
    assert.deepEqual(logs, ['[mop-bot] whoami request failed: Error']);
    logs.length = 0;
  }
});

test('an unexpected failure ends in the fixed private text', async () => {
  const { interaction, rec } = fakeInteraction({
    kind: 'chat',
    place: 'text',
    commandName: COMMAND.estimate,
    showModalThrows: true,
  });
  const { mop } = fakeMop();
  await handleInteraction(interaction, ctxWith(mop));
  assert.equal(lastContent(rec), t('common.failed'));
  assert.equal(rec.events.at(-1)?.method, 'reply');
  assert.deepEqual((rec.events.at(-1)?.payload as { flags?: unknown }).flags, MessageFlags.Ephemeral);
});

// ---------------------------------------------------------------------------------------------
// /showing
// ---------------------------------------------------------------------------------------------

function showingRun(attachment: FakeOptions['attachment'], note: string | null = null, answer?: Whoami | Error) {
  const { interaction, rec } = fakeInteraction({
    kind: 'chat',
    place: 'post',
    commandName: COMMAND.showing,
    strings: { note },
    attachment,
  });
  const { mop, calls } = fakeMop(answer);
  const net = fakeFetch();
  return { interaction, rec, calls, net, run: () => handleInteraction(interaction, ctxWith(mop, net.fetch)) };
}

test('/showing posts one bot message with its own copy of the image and reports the link lifetime', async () => {
  const s = showingRun({ url: USER_IMAGE_URL, contentType: 'image/png', size: 100 }, 'front view');
  await s.run();
  assert.deepEqual(s.net.urls, [USER_IMAGE_URL]);
  const posts = s.rec.sends.filter((x) => x.where === 'channel.send');
  assert.equal(posts.length, 1);
  const post = posts[0]?.payload ?? {};
  assert.equal(
    post.content,
    `${t('showing.caption', { author: 'Test Artist' })}\n${t('showing.note', { author: 'Test Artist', note: 'front view' })}`,
  );
  assert.equal(post.flags, MessageFlags.SuppressEmbeds);
  const files = post.files as { name?: string }[];
  assert.equal(files.length, 1);
  assert.equal(files[0]?.name, 'showing.png');

  const answer = lastContent(s.rec);
  assert.match(answer, /2038-01-19T03:14:07\.000Z/);
  assert.ok(!answer.includes(CDN_HOST), 'a link was shown');
  assert.ok(!logs.join('\n').includes(CDN_HOST), 'a link was logged');
  assert.deepEqual(s.calls.ids, [AUTHOR]);
});

test('/showing shows the note as the author text, with no markup, links or mentions', async () => {
  const note = `**bold** [click](https://fake.example.test) [two](https://fake.example.test/2) \`\`\`js\ncode\n\`\`\` @everyone @here <@&500000000000000001> <@${SOMEONE_ELSE}> <#${TEXT_OUT}> # heading`;
  const s = showingRun({ url: USER_IMAGE_URL, contentType: 'image/png', size: 100 }, note);
  await s.run();
  const post = s.rec.sends.find((x) => x.where === 'channel.send')?.payload ?? {};
  const content = String(post.content);
  const [caption, noteLine = '', ...rest] = content.split('\n');
  assert.equal(caption, t('showing.caption', { author: 'Test Artist' }));
  assert.deepEqual(rest, [], 'the note must stay on one line');
  assert.ok(noteLine?.startsWith('> Note from Test Artist: '));
  const shown = noteLine.slice('> Note from Test Artist: '.length);
  assert.ok(!/(?<!\\)\*\*/.test(shown), 'bold is live');
  assert.ok(!/(?<!\\)[[\]]/.test(shown), 'a masked link bracket is live');
  assert.ok(shown.includes('\\[click\\]') && shown.includes('\\[two\\]'), 'masked links are not escaped');
  assert.ok(!/(?<!\\)```/.test(shown), 'code fence is live');
  assert.ok(!/@(everyone|here)/.test(shown), '@everyone or @here is live');
  assert.ok(!/<[@#]/.test(shown), 'a user, role or channel mention is live');
  assert.deepEqual(post.allowedMentions, { parse: [] });
  assert.equal(post.flags, MessageFlags.SuppressEmbeds);
});

test('/showing from an account MOP does not know, or one without rights, posts and downloads nothing', async () => {
  const unknown = { ...knownArtist(), person: null, roles: [] } as unknown as Whoami;
  const noRights = { ...knownArtist(), roles: [] } as unknown as Whoami;
  const cases: [Whoami | Error, string][] = [
    [unknown, t('whoami.unknownAccount')],
    [noRights, t('whoami.noRights', { name: 'Test Artist' })],
    [new Error('down'), t('common.mopUnavailable')],
  ];
  for (const [answer, expected] of cases) {
    const s = showingRun({ url: USER_IMAGE_URL, contentType: 'image/png', size: 100 }, 'n', answer);
    await s.run();
    assert.equal(lastContent(s.rec), expected);
    assert.deepEqual(s.net.urls, []);
    assert.equal(s.rec.sends.filter((x) => x.where === 'channel.send').length, 0);
    assert.equal(s.rec.accessed.has('options'), false, 'the command fields were read');
    logs.length = 0;
  }
});

test('/showing refuses anything but an image, and too large images, without downloading', async () => {
  const cases: [FakeOptions['attachment'], string][] = [
    [{ url: USER_IMAGE_URL, contentType: 'application/pdf', size: 100 }, t('showing.notImage')],
    [{ url: USER_IMAGE_URL, contentType: null, size: 100 }, t('showing.notImage')],
    [{ url: USER_IMAGE_URL, contentType: 'image/svg+xml', size: 100 }, t('showing.notImage')],
    [{ url: USER_IMAGE_URL, contentType: 'image/png', size: 9 * 1024 * 1024 }, t('showing.tooLarge', { mb: 8 })],
  ];
  for (const [attachment, expected] of cases) {
    const s = showingRun(attachment);
    await s.run();
    assert.equal(lastContent(s.rec), expected, attachment?.contentType ?? 'no type');
    assert.deepEqual(s.net.urls, []);
    assert.equal(s.rec.sends.filter((x) => x.where === 'channel.send').length, 0);
  }
});

test('/showing never downloads from outside the Discord CDN', async () => {
  const s = showingRun({ url: 'https://fake.example.test/shot.png', contentType: 'image/png', size: 100 });
  await s.run();
  assert.deepEqual(s.net.urls, []);
  assert.equal(lastContent(s.rec), t('common.failed'));
  assert.ok(!logs.join('\n').includes('fake.example.test'));
});

test('inside the category the estimate form answer names the chosen complexity', async () => {
  const { interaction, rec } = fakeInteraction({
    kind: 'modal',
    place: 'post',
    customId: MODAL.estimate,
    fields: { hours: '12', complexity: ['complex'] },
  });
  const { mop, calls } = fakeMop();
  await handleInteraction(interaction, ctxWith(mop));
  assert.equal(
    lastContent(rec),
    t('estimate.result', { hours: '12', complexity: t('estimate.complexity.complex'), probe: t('common.probeOnly') }),
  );
  assert.deepEqual(calls.ids, []);
});

// ---------------------------------------------------------------------------------------------
// /logwork, подсказки дня, Edit, Void, /logedit — пробы, всё только в памяти бота
// ---------------------------------------------------------------------------------------------

type ButtonJson = { custom_id?: string; label?: string };

function buttonsOf(payload: Record<string, unknown>): ButtonJson[] {
  const rows = (payload.components ?? []) as { toJSON: () => { components: ButtonJson[] } }[];
  return rows.flatMap((row) => row.toJSON().components);
}

async function run(opts: FakeOptions, mem: Memory, answer?: Whoami | Error) {
  const { interaction, rec } = fakeInteraction(opts);
  const { mop, calls } = fakeMop(answer);
  await handleInteraction(interaction, ctxWith(mop, undefined, mem));
  return { rec, calls };
}

test('/logwork keeps the entry in memory and answers privately with Edit and Void', async () => {
  const mem = memory();
  const { rec } = await run(
    { kind: 'chat', place: 'text', commandName: COMMAND.logwork, strings: { time: '3h30m', comment: 'crate', date: '26.11' } },
    mem,
  );
  const answer = rec.sends.at(-1)?.payload ?? {};
  assert.equal(
    answer.content,
    `${t('logwork.understood', { duration: '3 h 30 min', comment: 'crate', date: '2026-11-26', probe: t('common.probeKept') })}\n${t('logwork.todayFromMop')}`,
  );
  assert.deepEqual(
    buttonsOf(answer).map((b) => [b.label, b.custom_id]),
    [
      ['Edit', entryCustomId('edit', 'entry-1')],
      ['Void', entryCustomId('void', 'entry-1')],
    ],
  );
  assert.deepEqual(mem.entries.list(AUTHOR).map((e) => [e.minutes, e.date, e.comment]), [[210, '2026-11-26', 'crate']]);
  assert.deepEqual(logs, [], 'something about the entry was logged');
});

test('/logwork with a bad time or date keeps nothing', async () => {
  for (const strings of [
    { time: '1.5', comment: 'c', date: null },
    { time: '1h', comment: '   ', date: null },
    { time: '1h', comment: 'c', date: '28.11' },
    { time: '1h', comment: 'c', date: '2026-02-30' },
  ]) {
    const mem = memory();
    const { rec } = await run({ kind: 'chat', place: 'text', commandName: COMMAND.logwork, strings }, mem);
    assert.equal(buttonsOf(rec.sends.at(-1)?.payload ?? {}).length, 0, JSON.stringify(strings));
    assert.deepEqual(mem.entries.list(AUTHOR), [], JSON.stringify(strings));
  }
});

test('date suggestions follow the person time zone from MOP and narrow by what is typed', async () => {
  const mem = memory();
  const ask = (value: string, answer?: Whoami) =>
    run({ kind: 'autocomplete', place: 'text', commandName: COMMAND.logwork, focused: { name: 'date', value } }, mem, answer);

  // 12:00 UTC: в Кирибати уже 28 ноября.
  const first = await ask('', knownArtist('Pacific/Kiritimati'));
  const choices = first.rec.events[0]?.payload as { name: string; value: string }[];
  assert.equal(choices.length, 14);
  assert.deepEqual(choices[0], { name: 'Today · Sat 28 Nov', value: '2026-11-28' });
  assert.deepEqual(choices[1], { name: 'Yesterday · Fri 27 Nov', value: '2026-11-27' });
  assert.deepEqual(choices[13], { name: 'Sun 15 Nov', value: '2026-11-15' });

  // Пояс запомнен: на следующие нажатия MOP не спрашивается.
  const second = await ask('thu');
  assert.deepEqual(second.calls.ids, []);
  assert.deepEqual(second.rec.events[0]?.payload, [
    { name: 'Thu 26 Nov', value: '2026-11-26' },
    { name: 'Thu 19 Nov', value: '2026-11-19' },
  ]);
});

test('date suggestions are empty, not the computer date, while MOP has not answered', async () => {
  const mem = memory();
  const { interaction, rec } = fakeInteraction({
    kind: 'autocomplete',
    place: 'text',
    commandName: COMMAND.logwork,
    focused: { name: 'date', value: '' },
  });
  const { mop, calls } = silentMop();
  await handleInteraction(interaction, ctxWith(mop, undefined, mem));
  assert.deepEqual(rec.events, [{ method: 'respond', payload: [] }]);
  assert.deepEqual(calls.ids, [AUTHOR]);

  for (const answer of [new Error('down'), { ...knownArtist(), person: null } as unknown as Whoami]) {
    const r = await run(
      { kind: 'autocomplete', place: 'text', commandName: COMMAND.logwork, focused: { name: 'date', value: '' } },
      memory(),
      answer,
    );
    assert.deepEqual(r.rec.events, [{ method: 'respond', payload: [] }]);
    logs.length = 0;
  }
});

test('Edit opens the form filled with the entry; submitting it answers what changed', async () => {
  const mem = seeded();
  const opened = await run({ kind: 'button', place: 'text', customId: entryCustomId('edit', SEEDED_ID) }, mem);
  const modal = opened.rec.events.find((e) => e.method === 'showModal')?.payload as { toJSON: () => { custom_id: string } };
  assert.equal(modal.toJSON().custom_id, entryCustomId('form', SEEDED_ID));
  assert.deepEqual(opened.calls.ids, [], 'opening the form must not wait for MOP');

  const { rec } = await run(
    {
      kind: 'modal',
      place: 'text',
      customId: entryCustomId('form', SEEDED_ID),
      fields: { time: '4h', date: '25.11', comment: 'blockout of the crate' },
    },
    mem,
  );
  assert.equal(
    lastContent(rec),
    t('entry.changed', {
      changes: [
        t('entry.change.minutes', { was: '3 h 30 min', became: '4 h' }),
        t('entry.change.date', { was: '2026-11-26', became: '2026-11-25' }),
      ].join('\n'),
      probe: t('common.probeKept'),
    }),
  );
  assert.deepEqual(mem.entries.get(AUTHOR, SEEDED_ID)?.minutes, 240);
  assert.deepEqual(logs, []);
});

test('the edit form uses the same rules as /logwork and keeps the entry on a mistake', async () => {
  const cases: [FakeOptions['fields'], string][] = [
    [{ time: '90', date: '', comment: 'c' }, t('logwork.error.format')],
    [{ time: '1h', date: '', comment: ' ' }, t('logwork.error.commentEmpty')],
    [{ time: '1h', date: '2026-11-28', comment: 'c' }, t('logwork.error.dateFuture')],
    [{ time: '1h', date: '31.02', comment: 'c' }, t('logwork.error.dateFormat')],
  ];
  for (const [fields, expected] of cases) {
    const mem = seeded();
    const { rec } = await run({ kind: 'modal', place: 'text', customId: entryCustomId('form', SEEDED_ID), fields }, mem);
    assert.equal(lastContent(rec), expected, JSON.stringify(fields));
    assert.equal(mem.entries.get(AUTHOR, SEEDED_ID)?.minutes, 210);
  }
});

test('an unchanged form says so; an empty day means today', async () => {
  const mem = seeded();
  const same = await run(
    {
      kind: 'modal',
      place: 'text',
      customId: entryCustomId('form', SEEDED_ID),
      fields: { time: '3h 30m', date: '2026-11-26', comment: 'blockout of the crate' },
    },
    mem,
  );
  assert.equal(lastContent(same.rec), t('entry.unchanged', { probe: t('common.probeKept') }));
  await run(
    { kind: 'modal', place: 'text', customId: entryCustomId('form', SEEDED_ID), fields: { time: '3h 30m', date: '', comment: 'x' } },
    mem,
  );
  assert.equal(mem.entries.get(AUTHOR, SEEDED_ID)?.date, '2026-11-27');
});

test('Void marks the entry voided, keeps it, and it can no longer be edited', async () => {
  const mem = seeded();
  const { rec } = await run({ kind: 'button', place: 'text', customId: entryCustomId('void', SEEDED_ID) }, mem);
  assert.equal(
    lastContent(rec),
    t('entry.voided', { entry: '3 h 30 min · blockout of the crate · 2026-11-26', probe: t('common.probeKept') }),
  );
  assert.equal(mem.entries.get(AUTHOR, SEEDED_ID)?.voided, true);
  for (const opts of [
    { kind: 'button', place: 'text', customId: entryCustomId('void', SEEDED_ID) },
    { kind: 'button', place: 'text', customId: entryCustomId('edit', SEEDED_ID) },
    { kind: 'modal', place: 'text', customId: entryCustomId('form', SEEDED_ID), fields: { time: '1h', comment: 'c' } },
  ] as FakeOptions[]) {
    const again = await run(opts, mem);
    assert.equal(lastContent(again.rec), t('entry.alreadyVoided'), opts.customId);
    assert.equal(again.rec.events.some((e) => e.method === 'showModal'), false);
  }
  // Аннулированную не предлагают и не открывают: править больше нечего.
  const list = await run({ kind: 'autocomplete', place: 'text', commandName: COMMAND.logedit, focused: { name: 'entry', value: '' } }, mem);
  assert.deepEqual(list.rec.events, [{ method: 'respond', payload: [] }]);
  const edit = await run({ kind: 'chat', place: 'text', commandName: COMMAND.logedit, strings: { entry: SEEDED_ID } }, mem);
  assert.equal(lastContent(edit.rec), t('logedit.nothing', { probe: t('common.probeKept') }));
});

test('/logedit suggests own entries newest first and opens the same form', async () => {
  const mem = seeded();
  mem.entries.add(AUTHOR, { minutes: 45, date: '2026-11-27', comment: 'daily sync' });
  const list = await run({ kind: 'autocomplete', place: 'text', commandName: COMMAND.logedit, focused: { name: 'entry', value: '' } }, mem);
  assert.deepEqual(list.rec.events[0]?.payload, [
    { name: 'Fri 27 Nov · 45m · daily sync', value: 'entry-2' },
    { name: 'Thu 26 Nov · 3h 30m · blockout of the crate', value: SEEDED_ID },
  ]);
  const narrowed = await run({ kind: 'autocomplete', place: 'text', commandName: COMMAND.logedit, focused: { name: 'entry', value: 'crate' } }, mem);
  assert.deepEqual(narrowed.rec.events[0]?.payload, [{ name: 'Thu 26 Nov · 3h 30m · blockout of the crate', value: SEEDED_ID }]);

  const opened = await run({ kind: 'chat', place: 'text', commandName: COMMAND.logedit, strings: { entry: SEEDED_ID } }, mem);
  const modal = opened.rec.events.find((e) => e.method === 'showModal')?.payload as { toJSON: () => { custom_id: string } };
  assert.equal(modal.toJSON().custom_id, entryCustomId('form', SEEDED_ID));
  assert.deepEqual(opened.calls.ids, []);

  const unknown = await run({ kind: 'chat', place: 'text', commandName: COMMAND.logedit, strings: { entry: 'typed text' } }, mem);
  assert.equal(lastContent(unknown.rec), t('logedit.pickFromList'));
});

test('/logedit with no entries says there is nothing to edit yet', async () => {
  const { rec } = await run({ kind: 'chat', place: 'text', commandName: COMMAND.logedit, strings: { entry: 'x' } }, memory());
  assert.equal(lastContent(rec), t('logedit.nothing', { probe: t('common.probeKept') }));
});

test('a failure inside a button or form is logged without the entry id', async () => {
  const mem = seeded();
  await run({ kind: 'button', place: 'text', customId: entryCustomId('edit', SEEDED_ID), showModalThrows: true }, mem);
  assert.equal(logs.length, 1);
  assert.ok(!logs[0]?.includes(SEEDED_ID), logs[0]);
});
