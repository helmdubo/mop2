// Перетаскивание на доске (web/src/cards.ts, moveTargets) и кнопки «Take into work» и «Return to
// queue» (cardRights). Подсказка решает только по праву человека и по самой плитке; предусловия
// карточки (нет ответственного, «On hold») отказывает база. Права повторяют private.start_right()
// и card_set_status миграции 20261128120000. Данные выдуманные. Запуск: npm test
import { cards, errors } from './load.mjs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const { cardRights, moveTargets } = cards;
const { databaseErrorText } = errors;

const status = (id, category, position, extra = {}) => ({ id, name: id, category, position, is_archived: false, ...extra });
const STATUSES = [
  status('New', 'queue', 10),
  status('Waiting', 'queue', 20),
  status('In Progress', 'work', 10),
  status('Polish', 'work', 20),
  status('Old work', 'work', 30, { is_archived: true }),
  status('In Review', 'review', 10),
  status('Done', 'done', 10),
];

function card(id, extra = {}) {
  return {
    id,
    project_id: 'p1',
    lane_id: 'Plant',
    parent_id: null,
    card_type_id: 'lod',
    pipeline_id: null,
    name: id,
    cell_id: 'north',
    assignee_id: 'vera',
    reviewer_id: null,
    status_id: 'New',
    is_on_hold: false,
    is_archived: false,
    is_on_board: true,
    effective_status_id: null,
    ...extra,
  };
}

const role = (role_key, cell_id = null) => ({ role_key, role_name: role_key, cell_id, cell_name: null, valid_from: '2026-01-01', valid_to: null });
const ME = {
  vera: { person: { id: 'vera' }, roles: [role('artist', 'north')], permissions: [] },
  leadVera: { person: { id: 'vera' }, roles: [role('cell_lead', 'north')], permissions: [] },
  lead: { person: { id: 'lead' }, roles: [role('cell_lead', 'north')], permissions: [] },
  otherLead: { person: { id: 'lead2' }, roles: [role('cell_lead', 'south')], permissions: [] },
  pm: { person: { id: 'pm' }, roles: [role('pm')], permissions: ['assign_cards', 'hold_cards', 'archive_cards'] },
  otherPm: { person: { id: 'pm2' }, roles: [role('pm')], permissions: ['assign_cards', 'hold_cards', 'archive_cards'] },
  teamLead: { person: { id: 'tl' }, roles: [role('team_lead')], permissions: [] },
  founder: { person: { id: 'f' }, roles: [role('founder')], permissions: ['assign_cards'] },
  noPerson: { person: null, roles: [], permissions: [] },
};

const CTX = { parent: null, hasStages: false, projectPmId: 'pm', statuses: STATUSES };
const targets = (me, item, ctx = CTX) => [...moveTargets(me, item, ctx).targets].sort();
const block = (me, item, ctx = CTX) => moveTargets(me, item, ctx).block;

describe('moveTargets: who may drag a card from the queue into work', () => {
  const queued = card('k');

  test('PM of the project, the cell lead, Team Lead and Founder: every open work column and the other queue column only for the lead', () => {
    assert.deepEqual(targets(ME.pm, queued), ['In Progress', 'Polish']);
    assert.deepEqual(targets(ME.teamLead, queued), ['In Progress', 'Polish']);
    assert.deepEqual(targets(ME.founder, queued), ['In Progress', 'Polish']);
    assert.deepEqual(targets(ME.lead, queued), ['In Progress', 'Polish', 'Waiting']);
  });

  test('a cell lead who is the responsible person moves the card like a lead', () => {
    assert.deepEqual(targets(ME.leadVera, queued), ['In Progress', 'Polish', 'Waiting']);
  });

  test('PM of another project and the lead of another cell may not drag it', () => {
    assert.equal(block(ME.otherPm, queued), 'rights');
    assert.equal(block(ME.otherLead, queued), 'rights');
    assert.equal(block(ME.pm, queued, { ...CTX, projectPmId: null }), 'rights', 'a project without a PM');
  });

  test('an artist does not drag on the web, even his own card: he acts in Discord', () => {
    assert.equal(block(ME.vera, queued), 'artist');
    assert.equal(block(ME.noPerson, queued), 'artist');
  });

  test('preconditions are left to the database: no responsible person, no cell, on hold still drag', () => {
    assert.deepEqual(targets(ME.pm, card('a', { assignee_id: null })), ['In Progress', 'Polish']);
    assert.deepEqual(targets(ME.founder, card('b', { assignee_id: null, cell_id: null })), ['In Progress', 'Polish']);
    assert.deepEqual(targets(ME.lead, card('c', { is_on_hold: true })), ['In Progress', 'Polish', 'Waiting']);
  });
});

describe('moveTargets: other moves', () => {
  test('from work back to the queue: the same people; inside work only the lead', () => {
    const working = card('k', { status_id: 'In Progress' });
    assert.deepEqual(targets(ME.pm, working), ['New', 'Waiting']);
    assert.deepEqual(targets(ME.teamLead, working), ['New', 'Waiting']);
    assert.deepEqual(targets(ME.lead, working), ['New', 'Polish', 'Waiting']);
  });

  test('review and done are never targets and their cards are moved only inside the category by the lead', () => {
    const inReview = card('k', { status_id: 'In Review' });
    assert.deepEqual(targets(ME.lead, inReview), []);
    assert.equal(block(ME.pm, inReview), 'rights');
    assert.equal(block(ME.founder, card('d', { status_id: 'Done' })), 'rights');
    for (const me of [ME.pm, ME.lead, ME.founder]) {
      for (const id of targets(me, card('k'))) assert.ok(!['In Review', 'Done'].includes(id), id);
    }
  });

  test('an archived status and the current column are not targets', () => {
    const working = card('k', { status_id: 'In Progress' });
    assert.ok(!targets(ME.lead, working).includes('Old work'));
    assert.ok(!targets(ME.lead, working).includes('In Progress'));
  });

  test('an object with stages and an archived card are not dragged by anyone', () => {
    for (const me of [ME.pm, ME.lead, ME.founder]) {
      assert.equal(block(me, card('o', { card_type_id: 'asset' }), { ...CTX, hasStages: true }), 'object');
      assert.equal(block(me, card('x', { is_archived: true, is_on_board: false })), 'archived');
      assert.equal(block(me, card('s'), { ...CTX, parent: card('p', { is_archived: true }) }), 'archived');
    }
  });
});

describe('card panel: Take into work and Return to queue', () => {
  const PANEL = { parent: null, kind: 'stage', category: 'queue', hasStages: false, projectPmId: 'pm' };

  test('take is shown to the PM of the project, the cell lead, Team Lead and Founder; not to another PM or lead', () => {
    for (const me of [ME.pm, ME.lead, ME.teamLead, ME.founder]) assert.equal(cardRights(me, card('k'), PANEL).take, true);
    for (const me of [ME.otherPm, ME.otherLead, ME.vera]) assert.equal(cardRights(me, card('k'), PANEL).take, false);
  });

  test('return to queue is shown to the same people for a card in work, also on hold', () => {
    const working = { ...PANEL, category: 'work' };
    for (const me of [ME.pm, ME.lead, ME.teamLead, ME.founder]) {
      assert.equal(cardRights(me, card('k', { is_on_hold: true }), working).requeue, true);
      assert.equal(cardRights(me, card('k'), working).take, false);
    }
    assert.equal(cardRights(ME.otherPm, card('k'), working).requeue, false);
    assert.equal(cardRights(ME.pm, card('k'), PANEL).requeue, false, 'not from the queue');
    assert.equal(cardRights(ME.pm, card('k'), { ...working, hasStages: true }).requeue, false, 'not an object with stages');
  });
});

describe('a database that does not have the new function yet', () => {
  test('PostgREST "function not found" shows that the action is coming, not "Something went wrong"', () => {
    const text = databaseErrorText({ code: 'PGRST202', message: 'Could not find the function public.card_move' });
    assert.match(text, /not available yet/);
  });
});
