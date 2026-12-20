import { BookingPublishBlocker } from '../enums/booking-publish-blocker.enum.js';
import { hasWork, isLocationOpen, publishBlocker } from './location-open.js';

const noWork = {
  hasShifts: false,
  hasBookableResources: false,
  hasHours: false,
  hasUpcomingSessions: false,
};
const working = { ...noWork, hasShifts: true };
const open = { closed: false, hasBookableServices: true, work: working };

describe('publishBlocker', () => {
  it.each([
    ['open', open, null],
    ['closed', { ...open, closed: true }, BookingPublishBlocker.CLOSED],
    [
      'no services',
      { ...open, hasBookableServices: false },
      BookingPublishBlocker.NO_SERVICES,
    ],
    ['no work', { ...open, work: noWork }, BookingPublishBlocker.NO_SCHEDULE],
    [
      'closed first',
      { closed: true, hasBookableServices: false, work: noWork },
      BookingPublishBlocker.CLOSED,
    ],
    [
      'services before work',
      { ...open, hasBookableServices: false, work: noWork },
      BookingPublishBlocker.NO_SERVICES,
    ],
  ])('%s', (_, facts, expected) => {
    expect(publishBlocker(facts)).toBe(expected);
    expect(isLocationOpen(facts)).toBe(expected === null);
  });
});

describe('hasWork', () => {
  it.each([
    ['nothing', noWork, false],
    ['a shift', working, true],
    [
      'a session ahead: a studio with classes only',
      { ...noWork, hasUpcomingSessions: true },
      true,
    ],
    [
      'a resource with location hours',
      { ...noWork, hasBookableResources: true, hasHours: true },
      true,
    ],
    [
      'a resource without hours',
      { ...noWork, hasBookableResources: true },
      false,
    ],
    ['hours without a resource', { ...noWork, hasHours: true }, false],
  ])('%s', (_, work, expected) => {
    expect(hasWork(work)).toBe(expected);
  });
});
