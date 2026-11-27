// Английский словарь бота. Ключи плоские; {name} — подстановка значения.
// Второй язык — файл рядом с тем же набором ключей (тип Messages ниже).
// Подписи ролей лежат под ключом 'role.<key из базы>'; чего нет в словаре, берётся из базы как есть.
// Ограничения Discord: описание команды и параметра — до 100 символов, заголовок формы — до 45,
// подпись поля формы — до 45.

export const en = {
  // Общее
  'common.refusedOutsideCategory': 'MOP works only in its own category on this server.',
  'common.failed': 'Something went wrong. Nothing was saved. Try again in a minute.',
  'common.mopUnavailable': 'MOP did not answer. Nothing was saved. Try again in a minute.',
  'common.probeOnly': 'Probe only, nothing saved.',

  // Роли
  'role.artist': 'Artist',
  'role.cell_lead': 'Cell Lead',
  'role.team_lead': 'Team Lead',
  'role.pm': 'PM',
  'role.founder': 'Founder',
  'role.withCell': '{role} ({cell})',

  // /whoami
  'cmd.whoami.description': 'Show who MOP thinks you are',
  'whoami.unknownAccount': 'MOP does not know this Discord account.',
  'whoami.noRights': '{name}: this account has no rights through Discord.',
  'whoami.known': '**{name}**\nRoles: {roles}',
  'whoami.via': 'Request seen by MOP as: {via}',

  // /logwork
  'cmd.logwork.description': 'Probe: show how the bot reads logged time. Saves nothing',
  'cmd.logwork.time': 'Time spent, for example 1h 40m, 1h, 60m',
  'cmd.logwork.comment': 'What you worked on',
  'cmd.logwork.date': 'Day of work as YYYY-MM-DD; today if empty',
  'logwork.understood': '{duration} · {comment} · {date}\n{probe}',
  'logwork.todayFromMop': 'Today is taken from your time zone in MOP.',
  'logwork.todayFromComputer': 'Today is taken from the bot computer: MOP did not give your time zone.',
  'logwork.duration.hm': '{h} h {m} min',
  'logwork.duration.h': '{h} h',
  'logwork.duration.m': '{m} min',
  'logwork.error.format': 'Could not read the time. Use one of: 1h 40m, 1h40m, 1h, 60m, 420m.',
  'logwork.error.minutesOver59': 'With hours, minutes go from 0 to 59: for example 1h 30m. Or give minutes only: 90m.',
  'logwork.error.zero': 'Time must be more than zero.',
  'logwork.error.tooLong': 'One record can be at most 24 h.',
  'logwork.error.dateFormat': 'Could not read the date. Use YYYY-MM-DD, for example 2026-11-24.',
  'logwork.error.dateFuture': 'The day of work cannot be in the future.',
  'logwork.error.commentEmpty': 'The comment cannot be empty.',

  // /remaining
  'cmd.remaining.description': 'Probe: form to update hours left. Saves nothing',
  'remaining.modal.title': 'Update hours left (probe)',
  'remaining.modal.hours': 'Hours left',
  'remaining.modal.hoursPlaceholder': 'for example 6',
  'remaining.result': 'Hours left as typed: {hours}\n{probe}',

  // /estimate
  'cmd.estimate.description': 'Probe: form for a blind estimate. Saves nothing',
  'estimate.modal.title': 'Blind estimate (probe)',
  'estimate.modal.hours': 'Hours',
  'estimate.modal.hoursPlaceholder': 'for example 12',
  'estimate.modal.complexity': 'Complexity',
  'estimate.complexity.simple': 'Simple',
  'estimate.complexity.medium': 'Medium',
  'estimate.complexity.complex': 'Complex',
  'estimate.result': 'Hours as typed: {hours}\nComplexity: {complexity}\n{probe}',

  // /showing
  'cmd.showing.description': 'Probe: mark a showing with an image. The bot posts its own copy here',
  'cmd.showing.image': 'Screenshot: PNG, JPEG, GIF or WebP, up to {mb} MB',
  'cmd.showing.note': 'Short note shown under the image',
  'showing.caption': 'Showing (probe, nothing saved).',
  'showing.captionWithNote': 'Showing (probe, nothing saved): {note}',
  'showing.notImage': 'Only an image can be a showing: PNG, JPEG, GIF or WebP.',
  'showing.tooLarge': 'The image is too large. The limit is {mb} MB.',
  'showing.cannotPost': 'The bot cannot post in this channel.',
  'showing.linkValidUntil': 'Posted. The link to the bot copy is valid until {until} ({h} h {m} min from now).',
  'showing.linkNoExpiry': 'Posted. The link to the bot copy carries no expiry mark.',

  // /mention-test
  'cmd.mentionTest.description': 'Probe: the bot posts a message here that mentions you',
  'mentionTest.message': '{mention} mention test from MOP. Did you get a notification?',
  'mentionTest.posted': 'Posted. Check whether the mention notified you.',
  'mentionTest.cannotPost': 'The bot cannot post in this channel.',
} as const;

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;
