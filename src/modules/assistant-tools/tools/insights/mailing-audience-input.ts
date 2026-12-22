import { Location } from '@prisma/client';
import { MailingFutureBookingFilter } from '../../../mailings/enums/mailing-future-booking-filter.enum.js';
import { MailingBrandContext } from '../../../mailings/interfaces/mailing-brand-context.interface.js';
import { MailingCampaignFilters } from '../../../mailings/interfaces/mailing-campaign-filters.interface.js';

/**
 * The brand as the one-off mailing audience reads it, as `MailingCampaignRulesService.preview` builds it, cut to the
 * locations of the connection: a client counts when the last visit was at one of them. SMS readiness and the booking
 * page only matter for sending, the audience never reads them. `locations` keep the brand order, the oldest first.
 */
export function audienceContext(
  brandId: string,
  locations: readonly Location[],
): MailingBrandContext {
  return {
    brandId,
    locations: locations.map((location) => ({
      id: location.id,
      name: location.name,
      timezone: location.timezone,
      currency: location.currency,
      smsReady: false,
      page: null,
    })),
    timezone: locations[0].timezone,
    currency: locations[0].currency,
  };
}

/** No filter at all; a caller turns on the ones it needs. */
export function noAudienceFilters(): MailingCampaignFilters {
  return {
    locationIds: [],
    staffIds: [],
    serviceIds: [],
    lastVisitFrom: null,
    lastVisitTo: null,
    futureBooking: MailingFutureBookingFilter.ANY,
    birthMonth: null,
    levelIds: [],
    bonusesExpiring: false,
    abonementEnding: false,
  };
}
