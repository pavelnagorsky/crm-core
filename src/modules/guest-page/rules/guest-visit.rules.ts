import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { isKindShown } from '../../booking-channels/rules/performers-shown.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { GuestVisit } from '../../bookings/interfaces/guest-visit.type.js';
import {
  canClientManageBooking,
  clientAccessExpiresAt,
  clientChangesUntil,
} from '../../bookings/rules/booking-client.rules.js';
import { servicesTotal } from '../../bookings/rules/booking-services-total.rules.js';
import { clientVisitEnd } from '../../bookings/rules/client-visit-time.rules.js';
import { isBookingReviewable } from '../../reviews/rules/review-eligibility.rules.js';
import { GuestPastVisitDto } from '../dto/guest-past-visit.dto.js';
import { GuestUpcomingVisitDto } from '../dto/guest-upcoming-visit.dto.js';
import { GuestVisitItemDto } from '../dto/guest-visit-item.dto.js';
import { GuestVisitContext } from '../interfaces/guest-visit-context.interface.js';

export function upcomingVisit(
  visit: GuestVisit,
  context: GuestVisitContext,
): GuestUpcomingVisitDto {
  const { location, now } = context;
  return {
    id: visit.id,
    locationId: visit.locationId,
    status: visit.status as BookingStatus,
    startAt: visit.startAt,
    endAt: clientVisitEnd(visit),
    partySize: visit.partySize,
    items: visit.items.map((item) => ({
      ...visitItem(item, context),
      byAbonement: item.abonementCounterId !== null,
    })),
    total: MoneyUtils.format(servicesTotal(visit.items)),
    canChange: canClientManageBooking(visit, location, now),
    changesUntil: clientChangesUntil(visit, location, now),
    manageToken: context.tokenOf(visit.id),
  };
}

export function pastVisit(
  visit: GuestVisit,
  context: GuestVisitContext,
): GuestPastVisitDto {
  const { bookingPath, bookableServiceIds } = context;
  const canRepeat = visit.items.every(({ serviceId }) =>
    bookableServiceIds.has(serviceId),
  );
  const canRate =
    !context.isReviewed &&
    canBeRated(visit, context.location.reviewsEnabled, context.now);
  return {
    id: visit.id,
    locationId: visit.locationId,
    startAt: visit.startAt,
    partySize: visit.partySize,
    items: visit.items.map((item) => visitItem(item, context)),
    rebookPath: canRepeat ? bookingPath : null,
    reviewToken: canRate ? context.tokenOf(visit.id) : null,
  };
}

/** While its link opens the review form; whether it has a review already is not checked. */
export function canBeRated(
  visit: GuestVisit,
  reviewsEnabled: boolean,
  now: Date,
): boolean {
  return (
    isBookingReviewable(visit, reviewsEnabled) &&
    clientAccessExpiresAt(visit) > now
  );
}

/** Where something works: null - in every location of the business. */
export function limitedTo(
  locationIds: readonly string[],
  allIds: readonly string[],
): string[] | null {
  const works = new Set(locationIds);
  return allIds.every((id) => works.has(id))
    ? null
    : allIds.filter((id) => works.has(id));
}

function visitItem(
  item: GuestVisit['items'][number],
  { shown }: GuestVisitContext,
): GuestVisitItemDto {
  return {
    serviceId: item.serviceId,
    staffId: item.staffId,
    serviceTitle: item.serviceTitle,
    staffName: isKindShown(shown, item.staffKind) ? item.staffName : null,
    staffKind: item.staffKind,
    serviceDuration: item.serviceDuration,
    clientShare: item.clientShare,
    people: item.people,
    imageUrl: item.service.imageFile?.url ?? null,
  };
}
