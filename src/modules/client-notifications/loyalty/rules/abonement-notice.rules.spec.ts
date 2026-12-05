import { abonementVisitsLabel, bookingPageLink } from './abonement-notice.rules.js';

describe('abonementVisitsLabel', () => {
  it.each([
    [1, '1 визит'],
    [2, '2 визита'],
    [3, '3 визита'],
    [5, '5 визитов'],
    [11, '11 визитов'],
    [21, '21 визит'],
    [22, '22 визита'],
  ])('%i', (count, label) => {
    expect(abonementVisitsLabel(count)).toBe(label);
  });
});

describe('bookingPageLink', () => {
  it('joins the base, the path and the slug, and is null without a page', () => {
    expect(bookingPageLink('klendo.by', '/b/', 'salon')).toBe('klendo.by/b/salon');
    expect(bookingPageLink('klendo.by', '/b/', undefined)).toBeNull();
  });
});
