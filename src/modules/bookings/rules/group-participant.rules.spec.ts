import { GroupSession } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  assertParticipantEdit,
  assertSeatsAllowed,
  isSameVisit,
  isSessionOpenOnline,
  seatsLimit,
} from './group-participant.rules.js';

const participant = { groupSessionId: 'session' };
const LOCKED = { errorCode: 'BOOKING_GROUP_PARTICIPANT_LOCKED' };

describe('assertParticipantEdit', () => {
  it.each([
    { startAt: '2026-12-20T10:00:00' },
    { endAt: '2026-12-20T11:00:00' },
    { staffId: 'other' },
    { addItems: [{ serviceId: 'massage' }] },
    { removeItemIds: ['item'] },
    { items: [{ id: 'item', people: 3 }] },
    { isCustomTime: true },
  ])('refuses what the session decides: %o', (dto) => {
    expect(() => assertParticipantEdit(participant, dto as never)).toThrow(
      expect.objectContaining(LOCKED),
    );
    expect(() =>
      assertParticipantEdit({ groupSessionId: null }, dto as never),
    ).not.toThrow();
  });

  it.each([
    { notes: 'a mat, please' },
    { items: [{ id: 'item', customPrice: '10.00' }] },
    { promoCode: 'SPRING' },
    { clientId: 'client' },
  ])('lets everything else be edited: %o', (dto) => {
    expect(() =>
      assertParticipantEdit(participant, dto as never),
    ).not.toThrow();
  });
});

describe('seats of one booking', () => {
  it('are one by default, the number of the service in the cabinet, at most 4 online', () => {
    expect(seatsLimit(null, true)).toBe(1);
    expect(seatsLimit(6, true)).toBe(6);
    expect(seatsLimit(6, false)).toBe(4);
    expect(seatsLimit(2, false)).toBe(2);
    expect(() => assertSeatsAllowed(5, 6, false)).toThrow(
      expect.objectContaining({ errorCode: 'BOOKING_PARTY_NOT_ALLOWED' }),
    );
    expect(() => assertSeatsAllowed(5, 6, true)).not.toThrow();
  });
});

describe('isSessionOpenOnline', () => {
  const now = new Date('2026-12-20T10:00:00Z');
  const window = {
    timezone: 'Europe/Minsk',
    advanceBookingWindowDays: 7,
    minimumBookingNoticeMinutes: 120,
  };
  const session = {
    status: 'SCHEDULED' as const,
    openedAt: now,
    startAt: new Date('2026-12-21T16:00:00Z'),
  };

  it('is open inside the booking window of the location', () => {
    expect(isSessionOpenOnline(session, window, now)).toBe(true);
  });

  it.each([
    ['cancelled', { status: 'CANCELLED' as const }],
    ['not opened yet', { openedAt: null }],
    [
      'later than the shortest notice',
      { startAt: new Date('2026-12-20T11:59:00Z') },
    ],
    ['after the window', { startAt: new Date('2026-12-27T10:00:00Z') }],
    ['started', { startAt: now }],
  ])('is closed: %s', (_case, patch) => {
    expect(isSessionOpenOnline({ ...session, ...patch }, window, now)).toBe(
      false,
    );
  });

  it('counts the last day by the calendar of the location', () => {
    // 26 December, 23:30 in Minsk is inside a window of 7 days from 20 December.
    const startAt = new Date('2026-12-26T20:30:00Z');
    expect(isSessionOpenOnline({ ...session, startAt }, window, now)).toBe(
      true,
    );
  });
});

describe('isSameVisit', () => {
  const session = {
    serviceId: 'yoga',
    staffId: 'anna',
    startAt: new Date('2026-12-21T16:00:00Z'),
    endAt: new Date('2026-12-21T17:00:00Z'),
    seats: 12,
    version: 1,
  } as GroupSession;

  it('ignores the seats and the version', () => {
    expect(isSameVisit(session, { ...session, seats: 5, version: 4 })).toBe(
      true,
    );
  });

  it.each([
    { staffId: 'oleg' },
    { serviceId: 'pilates' },
    { startAt: new Date('2026-12-21T15:30:00Z') },
    { endAt: new Date('2026-12-21T17:30:00Z') },
  ])('differs by what the price and the line depend on: %o', (patch) => {
    expect(isSameVisit(session, { ...session, ...patch })).toBe(false);
  });
});
