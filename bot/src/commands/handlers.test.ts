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
import { COMMAND, MODAL } from './definitions.js';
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
type Kind = 'chat' | 'modal' | 'messageMenu' | 'button';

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
  fields?: { hours?: string; complexity?: string[] };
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
  const state = { deferred: false, replied: false };
  const record = (method: string) => (payload: unknown) => {
    rec.events.push({ method, payload });
    if (payload && typeof payload === 'object' && 'content' in payload) {
      rec.sends.push({ where: method, payload: payload as Record<string, unknown> });
    }
    if (method === 'deferReply') state.deferred = true;
    if (method === 'reply') state.replied = true;
    return Promise.resolve();
  };

  const base = {
    channelId,
    guildId,
    guild: { channels: { cache: channels } },
    client: { channels: { cache: channels } },
    user: { id: AUTHOR },
    member: { id: SOMEONE_ELSE },
    commandName: opts.commandName,
    customId: opts.customId,
    get deferred() {
      return state.deferred;
    },
    get replied() {
      return state.replied;
    },
    get channel() {
      return channels.get(channelId) ?? null;
    },
    targetMessage: { content: 'not for the bot', attachments: new Map() },
    inCachedGuild: () => opts.place !== 'notCached',
    isRepliable: () => true,
    isChatInputCommand: () => opts.kind === 'chat',
    isModalSubmit: () => opts.kind === 'modal',
    isMessageContextMenuCommand: () => opts.kind === 'messageMenu',
    isButton: () => opts.kind === 'button',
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
    },
    fields: {
      getTextInputValue: () => opts.fields?.hours ?? '',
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

function knownArtist(): Whoami {
  return {
    via: 'bot',
    person: { display_name: 'Test Artist', today: '2026-11-27' },
    roles: [{ role_key: 'artist', role_name: 'Artist', cell_name: null }],
  } as unknown as Whoami;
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

function ctxWith(mop: MopClient, fetchImpl?: FetchLike): Context {
  return { allowed: { guildId: GUILD, categoryId: CATEGORY }, mop, fetch: fetchImpl };
}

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
const GUARD_READS = new Set(['isRepliable', 'inCachedGuild', 'channelId', 'guild', 'guildId', 'client', 'reply']);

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
];

test('outside the category: one ephemeral refusal and nothing else, on every path', async () => {
  for (const place of OUTSIDE) {
    for (const base of EVERY_INTERACTION) {
      const what = `${base.kind} ${base.commandName ?? base.customId} at ${place}`;
      const { interaction, rec } = fakeInteraction({ ...base, place });
      const { mop, calls } = fakeMop();
      const net = fakeFetch();
      await handleInteraction(interaction, ctxWith(mop, net.fetch));

      assert.deepEqual(
        rec.events,
        [
          {
            method: 'reply',
            payload: {
              content: t('common.refusedOutsideCategory'),
              flags: MessageFlags.Ephemeral,
              allowedMentions: { parse: [] },
            },
          },
        ],
        what,
      );
      const extra = [...rec.accessed].filter((p) => !GUARD_READS.has(p));
      assert.deepEqual(extra, [], `${what}: read ${extra.join(', ')} before the guard refused`);
      assert.deepEqual(calls.ids, [], `${what}: MOP was called`);
      assert.deepEqual(net.urls, [], `${what}: something was downloaded`);
      assert.deepEqual(logs, [], `${what}: something was logged`);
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
  ];
  for (const run of runs) {
    const { interaction } = fakeInteraction(run);
    const { mop, calls } = fakeMop();
    await handleInteraction(interaction, ctxWith(mop));
    assert.deepEqual(calls.ids, [AUTHOR], `${run.commandName} at ${run.place}`);
  }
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
  ];
  let mentionSends = 0;
  for (const run of runs) {
    const { interaction, rec } = fakeInteraction(run.opts);
    const { mop } = fakeMop(run.mop);
    await handleInteraction(interaction, ctxWith(mop, fakeFetch().fetch));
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
