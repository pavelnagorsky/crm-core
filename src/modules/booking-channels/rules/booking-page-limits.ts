import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { PageLimitFacts } from '../interfaces/page-limit-facts.interface.js';

/** One page of its own per location, one network page per brand; null when the page may be created. */
export function pageLimitViolation(
  scope: BookingPageScope,
  facts: PageLimitFacts,
): ErrorCodeEntry | null {
  if (scope === BookingPageScope.LOCATION)
    return facts.ownPageExists ? ErrorCode.BOOKING_PAGE_ALREADY_EXISTS : null;
  return facts.networkPageExists ? ErrorCode.BOOKING_NETWORK_PAGE_EXISTS : null;
}
