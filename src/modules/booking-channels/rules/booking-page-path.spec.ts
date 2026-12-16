import { bookingPagePath } from './booking-page-path.js';

describe('bookingPagePath', () => {
  it('is the slug of a page', () => {
    expect(bookingPagePath('lokon')).toBe('lokon');
    expect(bookingPagePath('lokon', null)).toBe('lokon');
  });

  it('adds the location of a network page', () => {
    expect(bookingPagePath('lokon-set', 'nemiga')).toBe('lokon-set/nemiga');
  });
});
