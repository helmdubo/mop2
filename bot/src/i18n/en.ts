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
  'common.probeKept': 'Probe only: kept until the bot restarts, nothing saved in MOP.',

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
  'cmd.logwork.date': 'Day of work: pick from the list or type YYYY-MM-DD or DD.MM; today if empty',
  'logwork.understood': '{duration} · {comment} · {date}\n{probe}',
  'logwork.day.today': 'Today · {day}',
  'logwork.day.yesterday': 'Yesterday · {day}',
  'duration.short.hm': '{h}h {m}m',
  'duration.short.h': '{h}h',
  'duration.short.m': '{m}m',
  'logwork.todayFromMop': 'Today is taken from your time zone in MOP.',
  'logwork.todayFromComputer': 'Today is taken from the bot computer: MOP did not give your time zone.',
  'logwork.duration.hm': '{h} h {m} min',
  'logwork.duration.h': '{h} h',
  'logwork.duration.m': '{m} min',
  'logwork.error.format': 'Could not read the time. Use one of: 1h 40m, 1h40m, 1h, 60m, 420m.',
  'logwork.error.minutesOver59': 'With hours, minutes go from 0 to 59: for example 1h 30m. Or give minutes only: 90m.',
  'logwork.error.zero': 'Time must be more than zero.',
  'logwork.error.tooLong': 'One record can be at most 24 h.',
  'logwork.error.dateFormat': 'Could not read the date. Use YYYY-MM-DD, DD.MM or DD.MM.YYYY, for example 2026-11-24 or 24.11.',
  'logwork.error.dateFuture': 'The day of work cannot be in the future.',
  'logwork.error.commentEmpty': 'The comment cannot be empty.',

  // Запись пробы: кнопки, форма правки, /logedit
  'entry.line': '{duration} · {comment} · {date}',
  'entry.button.edit': 'Edit',
  'entry.button.void': 'Void',
  'entry.modal.title': 'Edit time entry (probe)',
  'entry.modal.time': 'Time spent',
  'entry.modal.timePlaceholder': 'for example 1h 40m',
  'entry.modal.date': 'Day of work',
  'entry.modal.datePlaceholder': 'YYYY-MM-DD or DD.MM; today if empty',
  'entry.modal.comment': 'What you worked on',
  'entry.notYours':
    'This entry is not among yours in the bot memory. Only the person who made an entry can change it, and entries are gone after the bot restarts.',
  'entry.alreadyVoided': 'This entry is already voided. A voided entry stays in its history and cannot be edited.',
  'entry.voided': 'Voided: {entry}\nA voided entry is not deleted: it stays in its history.\n{probe}',
  'entry.changed': 'Changed:\n{changes}\n{probe}',
  'entry.unchanged': 'Nothing changed.\n{probe}',
  'entry.change.minutes': 'Time: {was} → {became}',
  'entry.change.date': 'Day: {was} → {became}',
  'entry.change.comment': 'Comment: {was} → {became}',
  'cmd.logedit.description': 'Probe: pick one of your entries and edit it. Saves nothing in MOP',
  'cmd.logedit.entry': 'Your entry: pick from the list',
  'logedit.choice': '{day} · {duration} · {comment}',
  'logedit.pickFromList': 'Pick one of your entries from the list that opens in the entry field. Only your own entries are there.',
  'logedit.nothing':'You have no entries to edit yet. Make one with /logwork first.\n{probe}',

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
  'showing.caption': 'Showing by {author} (probe, nothing saved).',
  'showing.note': '> Note from {author}: {note}',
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
