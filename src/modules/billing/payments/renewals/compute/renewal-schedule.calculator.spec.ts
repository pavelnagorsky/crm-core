import { RenewalScheduleCalculator } from './renewal-schedule.calculator.js';

const TZ = 'Europe/Warsaw';

describe('RenewalScheduleCalculator', () => {
  it('10:00 of the last paid day, on both sides of the change of the clocks', () => {
    // The paid period ends with 27 and with 28 March 2027; the clocks go forward on the 28th.
    expect(
      RenewalScheduleCalculator.chargeAt(new Date('2027-03-27T23:00:00Z'), TZ),
    ).toEqual(new Date('2027-03-27T09:00:00Z'));
    expect(
      RenewalScheduleCalculator.chargeAt(new Date('2027-03-28T22:00:00Z'), TZ),
    ).toEqual(new Date('2027-03-28T08:00:00Z'));
  });

  it('tries again one and three days after the first try, no more', () => {
    const first = new Date('2027-02-11T09:07:00Z');
    const retry = (number: number) =>
      RenewalScheduleCalculator.retryAt(first, number, TZ);
    expect([retry(1), retry(2), retry(3)]).toEqual([
      new Date('2027-02-12T09:00:00Z'),
      new Date('2027-02-14T09:00:00Z'),
      null,
    ]);
  });
});
