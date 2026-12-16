import { nextAnchor, normalizeMembers } from './channel-members.js';

const active = new Set(['a', 'b', 'c']);

describe('normalizeMembers', () => {
  it.each([
    ['a valid network list', { requested: ['b', 'a'], minimum: 2 }, ['b', 'a']],
    ['a repeat', { requested: ['a', 'a', 'b'], minimum: 2 }, null],
    ['a location of another brand', { requested: ['a', 'x'], minimum: 2 }, null],
    ['a deleted location', { requested: ['a', 'deleted'], minimum: 2 }, null],
    ['one location of a network page', { requested: ['a'], minimum: 2 }, null],
    ['an empty list', { requested: [], minimum: 1 }, null],
    ['a widget keeping its location', { ownerId: 'a', requested: ['c', 'a'], minimum: 1 }, ['c', 'a']],
    ['a widget with its location alone', { ownerId: 'a', requested: ['a'], minimum: 1 }, ['a']],
    ['a widget without its location', { ownerId: 'a', requested: ['b', 'c'], minimum: 1 }, null],
  ])('%s', (_, input, expected) => {
    expect(normalizeMembers({ ...input, activeBrandIds: active })).toEqual(expected);
  });
});

describe('nextAnchor', () => {
  it('keeps the anchor while it is a member', () => {
    expect(nextAnchor(['b', 'a'], 'a')).toBe('a');
  });

  it('takes the first member when the anchor left', () => {
    expect(nextAnchor(['c', 'b'], 'a')).toBe('c');
  });

  it('keeps the anchor of a channel without members', () => {
    expect(nextAnchor([], 'a')).toBe('a');
  });
});
