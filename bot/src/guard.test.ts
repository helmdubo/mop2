import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAllowedPlace, type ChannelPlace } from './guard.js';

// Выдуманные номера.
const GUILD = '100000000000000001';
const OTHER_GUILD = '100000000000000002';
const CATEGORY = '200000000000000001';
const OTHER_CATEGORY = '200000000000000002';
const FORUM = '300000000000000001';
const allowed = { guildId: GUILD, categoryId: CATEGORY };

const channel = (parentId: string | null, guildId: string | null = GUILD): ChannelPlace => ({
  guildId,
  isThread: false,
  parentId,
  parentCategoryId: null,
});
const thread = (parentCategoryId: string | null, guildId: string | null = GUILD): ChannelPlace => ({
  guildId,
  isThread: true,
  parentId: FORUM,
  parentCategoryId,
});

test('a channel in the category is allowed', () => {
  assert.equal(isAllowedPlace(channel(CATEGORY), allowed), true);
});

test('a thread or forum post whose parent channel is in the category is allowed', () => {
  assert.equal(isAllowedPlace(thread(CATEGORY), allowed), true);
});

test('a channel in another category is refused', () => {
  assert.equal(isAllowedPlace(channel(OTHER_CATEGORY), allowed), false);
});

test('a channel without a category is refused', () => {
  assert.equal(isAllowedPlace(channel(null), allowed), false);
});

test('a thread under a channel of another category is refused', () => {
  assert.equal(isAllowedPlace(thread(OTHER_CATEGORY), allowed), false);
});

test('a thread whose parent is unknown is refused', () => {
  assert.equal(isAllowedPlace(thread(null), allowed), false);
});

test('a thread is judged by its parent category, not by its own parent id', () => {
  // Родитель треда — сам канал форума, а не категория: даже если номер совпал, это не категория.
  const place: ChannelPlace = { guildId: GUILD, isThread: true, parentId: CATEGORY, parentCategoryId: OTHER_CATEGORY };
  assert.equal(isAllowedPlace(place, allowed), false);
});

test('another server is refused even with the same category id', () => {
  assert.equal(isAllowedPlace(channel(CATEGORY, OTHER_GUILD), allowed), false);
  assert.equal(isAllowedPlace(channel(CATEGORY, null), allowed), false);
});

test('an unknown place (not in cache, DM) is refused', () => {
  assert.equal(isAllowedPlace(null, allowed), false);
});
