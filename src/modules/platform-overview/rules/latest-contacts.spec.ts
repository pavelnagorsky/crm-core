import { describe, expect, it } from 'vitest';
import { LastContactKind } from '../enums/last-contact-kind.enum.js';
import { latestContacts } from './latest-contacts.js';

const { NOTE, REPLY } = LastContactKind;
const day = (date: number) => new Date(Date.UTC(2026, 11, date));

describe('latestContacts', () => {
  it('keeps the latest contact of each subject, whatever the order', () => {
    const contacts = [
      { subjectId: 'a', kind: NOTE, at: day(1) },
      { subjectId: 'a', kind: REPLY, at: day(5) },
      { subjectId: 'b', kind: NOTE, at: day(3) },
      { subjectId: 'a', kind: NOTE, at: day(4) },
    ];
    const expected = new Map([
      ['a', { kind: REPLY, at: day(5) }],
      ['b', { kind: NOTE, at: day(3) }],
    ]);
    expect(latestContacts(contacts)).toEqual(expected);
    expect(latestContacts([...contacts].reverse())).toEqual(expected);
  });
});
