import { BookingPublishBlocker } from '../enums/booking-publish-blocker.enum.js';
import { isLocationOpen, publishBlocker } from './location-open.js';

const open = { closed: false, hasBookableServices: true, hasShifts: true };

describe('publishBlocker', () => {
  it.each([
    ['open', open, null],
    ['closed', { ...open, closed: true }, BookingPublishBlocker.CLOSED],
    ['no services', { ...open, hasBookableServices: false }, BookingPublishBlocker.NO_SERVICES],
    ['no shifts', { ...open, hasShifts: false }, BookingPublishBlocker.NO_SCHEDULE],
    ['closed first', { closed: true, hasBookableServices: false, hasShifts: false }, BookingPublishBlocker.CLOSED],
    ['services before shifts', { ...open, hasBookableServices: false, hasShifts: false }, BookingPublishBlocker.NO_SERVICES],
  ])('%s', (_, facts, expected) => {
    expect(publishBlocker(facts)).toBe(expected);
    expect(isLocationOpen(facts)).toBe(expected === null);
  });
});
