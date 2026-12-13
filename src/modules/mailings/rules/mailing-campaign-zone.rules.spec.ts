import { campaignScheduleZone } from './mailing-campaign-zone.rules.js';

const locations = [
  { id: 'l1', timezone: 'Europe/Minsk' },
  { id: 'l2', timezone: 'Europe/Moscow' },
  { id: 'l3', timezone: 'Asia/Almaty' },
];

describe('campaignScheduleZone', () => {
  it('takes the first location of the brand the mailing goes from', () => {
    expect(campaignScheduleZone(locations, ['l3', 'l2'], 'UTC')).toBe('Europe/Moscow');
  });

  it('takes the first location of the brand when the mailing goes from all', () => {
    expect(campaignScheduleZone(locations, [], 'UTC')).toBe('Europe/Minsk');
  });

  it('falls back when no location matches', () => {
    expect(campaignScheduleZone(locations, ['gone'], 'Europe/Minsk')).toBe('Europe/Minsk');
    expect(campaignScheduleZone([], [], 'Europe/Minsk')).toBe('Europe/Minsk');
  });
});
