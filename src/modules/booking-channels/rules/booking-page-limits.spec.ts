import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { pageLimitViolation } from './booking-page-limits.js';

describe('pageLimitViolation', () => {
  it.each([
    [BookingPageScope.LOCATION, false, false, null],
    [BookingPageScope.LOCATION, true, false, ErrorCode.BOOKING_PAGE_ALREADY_EXISTS],
    [BookingPageScope.LOCATION, false, true, null],
    [BookingPageScope.NETWORK, false, false, null],
    [BookingPageScope.NETWORK, true, false, null],
    [BookingPageScope.NETWORK, false, true, ErrorCode.BOOKING_NETWORK_PAGE_EXISTS],
  ])('%s, own %s, network %s', (scope, ownPageExists, networkPageExists, expected) => {
    expect(pageLimitViolation(scope, { ownPageExists, networkPageExists })).toBe(expected);
  });
});
