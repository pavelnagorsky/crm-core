import {
  seriesDaysLong,
  seriesDaysShort,
  seriesTermShort,
} from './series-schedule.rules.js';

describe('the schedule of a series in words', () => {
  it('SMS: one day in full, several short, every day as a word', () => {
    expect(seriesDaysShort([4])).toBe('по четвергам');
    expect(seriesDaysShort([4, 2])).toBe('вт, чт');
    expect(seriesDaysShort([1, 2, 3, 4, 5, 6, 7])).toBe('каждый день');
  });

  it('email: every day in full', () => {
    expect(seriesDaysLong([4])).toBe('по четвергам');
    expect(seriesDaysLong([5, 1, 3])).toBe(
      'по понедельникам, средам и пятницам',
    );
    expect(seriesDaysLong([7, 6, 5, 4, 3, 2, 1])).toBe('каждый день');
  });

  it('the term names the last day only when there is one', () => {
    expect(seriesTermShort('17.12', null)).toBe('17.12');
    expect(seriesTermShort('17.12', '2027-03-04')).toBe('17.12 по 04.03');
  });
});
