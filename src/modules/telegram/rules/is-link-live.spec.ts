import { isLinkLive } from './is-link-live.js';

const CONNECTED = new Date('2026-12-24T12:00:05.700Z');
const person = (sessionsRevokedAt: string | null) => ({
  sessionsRevokedAt:
    sessionsRevokedAt === null ? null : Date.parse(sessionsRevokedAt),
});

describe('isLinkLive', () => {
  it('is live while the sessions were never ended or ended before it', () => {
    expect(isLinkLive(CONNECTED, person(null))).toBe(true);
    expect(isLinkLive(CONNECTED, person('2026-12-24T12:00:04Z'))).toBe(true);
  });

  it('is dead after the sessions ended, in the same second too', () => {
    expect(isLinkLive(CONNECTED, person('2026-12-24T12:00:05Z'))).toBe(false);
    expect(isLinkLive(CONNECTED, person('2026-12-24T12:00:06Z'))).toBe(false);
  });

  it('is dead for a deleted person', () => {
    expect(isLinkLive(CONNECTED, null)).toBe(false);
  });
});
