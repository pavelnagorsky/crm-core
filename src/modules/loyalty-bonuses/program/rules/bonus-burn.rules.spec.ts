import { bonusBurnDay } from './bonus-burn.rules.js';

const program = {
  enabled: true,
  enabledAt: new Date('2026-03-01T06:00:00Z'),
  expiryDays: 180,
};
const account = {
  balance: 50,
  lastActivityOn: new Date('2026-06-10T00:00:00Z'),
  createdAt: new Date('2026-01-15T10:00:00Z'),
};

describe('bonusBurnDay', () => {
  it('counts expiryDays from the latest of the account start, the last activity and the switch-on', () => {
    expect(bonusBurnDay(account, program, 'Europe/Minsk')).toBe('2026-12-07');
    expect(bonusBurnDay({ ...account, lastActivityOn: null }, program, 'Europe/Minsk')).toBe(
      '2026-08-28',
    );
  });

  it('a switch-on after a pause moves the start', () => {
    const later = { ...program, enabledAt: new Date('2026-09-01T06:00:00Z') };
    expect(bonusBurnDay(account, later, 'Europe/Minsk')).toBe('2027-02-28');
  });

  it('nothing burns: program off, no expiry, empty balance, no program', () => {
    expect(bonusBurnDay(account, { ...program, enabled: false }, 'UTC')).toBeNull();
    expect(bonusBurnDay(account, { ...program, expiryDays: null }, 'UTC')).toBeNull();
    expect(bonusBurnDay({ ...account, balance: 0 }, program, 'UTC')).toBeNull();
    expect(bonusBurnDay(account, null, 'UTC')).toBeNull();
  });
});
