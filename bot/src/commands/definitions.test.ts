// Проверка без Discord: описания команд и формы собираются, а проверки discord.js в toJSON()
// их принимают. Заодно Node загружает discord.js по-настоящему (именованные импорты из CommonJS).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApplicationCommandOptionType, ApplicationCommandType, ComponentType } from 'discord.js';
import { checkEntry } from '../probe/entries.js';
import { COMMAND, FIELD, MODAL, commandDefinitions, entryCustomId, parseEntryCustomId } from './definitions.js';
import { entryModal, estimateModal, remainingModal } from './handlers.js';

test('seven slash commands are defined, all for servers only', () => {
  const commands = commandDefinitions();
  assert.deepEqual(
    commands.map((c) => c.name),
    [
      COMMAND.whoami,
      COMMAND.logwork,
      COMMAND.logedit,
      COMMAND.remaining,
      COMMAND.estimate,
      COMMAND.showing,
      COMMAND.mentionTest,
    ],
  );
  for (const command of commands) assert.deepEqual(command.contexts, [0]);
});

test('there are no message or user menu actions: every command is a slash command', () => {
  // Действие над сообщением любой участник может навести на любое сообщение сервера.
  for (const command of commandDefinitions()) {
    assert.equal(command.type ?? ApplicationCommandType.ChatInput, ApplicationCommandType.ChatInput, command.name);
  }
});

test('/showing takes a required image attachment and an optional note', () => {
  const showing = commandDefinitions().find((c) => c.name === COMMAND.showing);
  const options = (showing && 'options' in showing ? showing.options : []) ?? [];
  assert.deepEqual(
    options.map((o) => [o.name, o.type, o.required ?? false]),
    [
      ['image', ApplicationCommandOptionType.Attachment, true],
      ['note', ApplicationCommandOptionType.String, false],
    ],
  );
});

const optionsOf = (name: string) => {
  const command = commandDefinitions().find((c) => c.name === name);
  return ((command && 'options' in command ? command.options : []) ?? []) as {
    name: string;
    type: number;
    required?: boolean;
    autocomplete?: boolean;
  }[];
};

test('/logwork has time and comment required and date optional with suggestions', () => {
  assert.deepEqual(
    optionsOf(COMMAND.logwork).map((o) => [o.name, o.required ?? false, o.autocomplete ?? false]),
    [
      ['time', true, false],
      ['comment', true, false],
      ['date', false, true],
    ],
  );
});

test('/logedit has one required entry option with suggestions', () => {
  assert.deepEqual(
    optionsOf(COMMAND.logedit).map((o) => [o.name, o.type, o.required ?? false, o.autocomplete ?? false]),
    [['entry', ApplicationCommandOptionType.String, true, true]],
  );
});

test('the edit form is prefilled with the entry and reads back to the same entry', () => {
  const entry = { id: 'entry-1', ownerId: '400000000000000011', minutes: 210, date: '2026-11-26', comment: 'crate', voided: false };
  const modal = entryModal(entry).toJSON();
  assert.equal(modal.custom_id, entryCustomId('form', 'entry-1'));
  const inputs = modal.components.map((c) => (c.type === ComponentType.Label ? c.component : null));
  const values = Object.fromEntries(
    inputs.map((i) => (i && i.type === ComponentType.TextInput ? [i.custom_id, { value: i.value, required: i.required }] : ['?', {}])),
  );
  assert.deepEqual(values, {
    [FIELD.time]: { value: '3h 30m', required: true },
    [FIELD.date]: { value: '2026-11-26', required: false },
    [FIELD.comment]: { value: 'crate', required: true },
  });
  assert.deepEqual(checkEntry({ time: '3h 30m', comment: 'crate', date: '2026-11-26' }, '2026-11-27'), {
    ok: true,
    value: { minutes: 210, comment: 'crate', date: '2026-11-26' },
  });
});

test('entry custom ids carry only the entry id and fit Discord', () => {
  const id = '123e4567-e89b-12d3-a456-426614174000';
  for (const action of ['edit', 'void', 'form'] as const) {
    const customId = entryCustomId(action, id);
    assert.ok(customId.length <= 100);
    assert.deepEqual(parseEntryCustomId(customId), { action, entryId: id });
  }
  assert.equal(parseEntryCustomId(MODAL.remaining), null);
  assert.equal(parseEntryCustomId('probe:entry-edit:'), null);
});

test('the remaining form has one text field inside a label', () => {
  const modal = remainingModal().toJSON();
  assert.equal(modal.custom_id, MODAL.remaining);
  assert.equal(modal.components.length, 1);
  const [label] = modal.components;
  assert.equal(label?.type, ComponentType.Label);
  assert.equal(label && 'component' in label ? label.component.type : null, ComponentType.TextInput);
});

test('the estimate form has hours and a complexity select inside labels', () => {
  const modal = estimateModal().toJSON();
  assert.equal(modal.custom_id, MODAL.estimate);
  const inner = modal.components.map((c) => (c.type === ComponentType.Label ? c.component : null));
  assert.equal(inner[0]?.type, ComponentType.TextInput);
  assert.equal(inner[0]?.custom_id, FIELD.hours);
  assert.equal(inner[1]?.type, ComponentType.StringSelect);
  assert.equal(inner[1]?.custom_id, FIELD.complexity);
  const select = inner[1];
  assert.deepEqual(
    select && select.type === ComponentType.StringSelect ? select.options.map((o) => o.value) : [],
    ['simple', 'medium', 'complex'],
  );
});
