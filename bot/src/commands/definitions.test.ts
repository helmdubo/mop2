// Проверка без Discord: описания команд и формы собираются, а проверки discord.js в toJSON()
// их принимают. Заодно Node загружает discord.js по-настоящему (именованные импорты из CommonJS).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApplicationCommandType, ComponentType } from 'discord.js';
import { COMMAND, FIELD, MARK_SHOWING, MODAL, commandDefinitions } from './definitions.js';
import { estimateModal, remainingModal } from './handlers.js';

test('six commands are defined, all for servers only', () => {
  const commands = commandDefinitions();
  assert.deepEqual(
    commands.map((c) => c.name),
    [COMMAND.whoami, COMMAND.logwork, COMMAND.remaining, COMMAND.estimate, COMMAND.mentionTest, MARK_SHOWING],
  );
  const menu = commands.at(-1);
  assert.equal(menu?.type, ApplicationCommandType.Message);
  for (const command of commands) assert.deepEqual(command.contexts, [0]);
});

test('/logwork has time and comment required and date optional', () => {
  const logwork = commandDefinitions().find((c) => c.name === COMMAND.logwork);
  const options = (logwork && 'options' in logwork ? logwork.options : []) ?? [];
  assert.deepEqual(
    options.map((o) => [o.name, o.required ?? false]),
    [
      ['time', true],
      ['comment', true],
      ['date', false],
    ],
  );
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
