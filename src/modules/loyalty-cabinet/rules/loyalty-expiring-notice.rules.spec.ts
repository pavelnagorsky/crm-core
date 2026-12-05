import { isExpiringNoticeTime } from './loyalty-expiring-notice.rules.js';

describe('isExpiringNoticeTime', () => {
  it('the expiring notice goes from 12:00 of the zone of the account', () => {
    // 2026-11-20 08:59 UTC is 11:59 in Minsk, 09:00 UTC is 12:00.
    expect(isExpiringNoticeTime(new Date('2026-11-20T08:59:00Z'), 'Europe/Minsk')).toBe(false);
    expect(isExpiringNoticeTime(new Date('2026-11-20T09:00:00Z'), 'Europe/Minsk')).toBe(true);
    expect(isExpiringNoticeTime(new Date('2026-11-20T09:00:00Z'), 'America/New_York')).toBe(
      false,
    );
  });
});
