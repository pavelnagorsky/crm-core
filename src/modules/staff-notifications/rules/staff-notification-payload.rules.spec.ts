import { shortClientName } from './staff-notification-payload.rules.js';
import {
  decodeStaffNotificationCursor,
  encodeStaffNotificationCursor,
} from './staff-notification-cursor.rules.js';

describe('shortClientName', () => {
  it('keeps the first name and the initial of the last name', () => {
    expect(shortClientName('Анна', 'козлова')).toBe('Анна К.');
    expect(shortClientName('Анна', '')).toBe('Анна');
    expect(shortClientName(' ', null)).toBeNull();
  });
});

describe('staff notification cursor', () => {
  it('reads back what it wrote and refuses anything else', () => {
    const cursor = {
      deliveredAt: new Date('2026-12-02T10:00:00.123Z'),
      id: '5f1c',
    };
    expect(
      decodeStaffNotificationCursor(encodeStaffNotificationCursor(cursor)),
    ).toEqual(cursor);
    expect(decodeStaffNotificationCursor('garbage')).toBeNull();
  });
});
