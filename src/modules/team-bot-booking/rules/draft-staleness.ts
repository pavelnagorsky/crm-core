import { Client, TeamBookingDraft } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingDraftNotice } from '../enums/booking-draft-notice.enum.js';
import { DraftContext } from '../interfaces/draft-context.interface.js';
import { DraftData } from '../interfaces/draft-data.type.js';
import {
  chosenServices,
  isDurationOf,
  isHourly,
  performersOf,
} from './draft-services.js';
import { shownDayOf } from './draft-step.js';

/** An answer that cannot be booked any more, and why; null: everything is still there. */
export function staleAnswer(
  draft: TeamBookingDraft,
  client: Client | null,
  { catalog, now, today, location, ownStaffId }: DraftContext,
): { data: DraftData; notice: BookingDraftNotice } | null {
  const { serviceIds, staffId, day, time } = draft;
  if (draft.clientId && !client)
    return {
      data: { clientId: null, clientName: null },
      notice: BookingDraftNotice.CLIENT_GONE,
    };
  const performers = performersOf(catalog, serviceIds);
  const isServiceGone =
    chosenServices(catalog, serviceIds).length < serviceIds.length ||
    (!!ownStaffId && !performers.some(({ id }) => id === ownStaffId));
  if (serviceIds.length && isServiceGone)
    return {
      data: { serviceIds: [], durationMinutes: null },
      notice: BookingDraftNotice.SERVICE_GONE,
    };
  if (staffId && !ownStaffId && !performers.some(({ id }) => id === staffId))
    return { data: { staffId: null }, notice: BookingDraftNotice.STAFF_GONE };
  const hourly = chosenServices(catalog, serviceIds).find(isHourly);
  if (
    hourly &&
    draft.durationMinutes &&
    !isDurationOf(hourly, draft.durationMinutes)
  )
    return {
      data: { durationMinutes: null },
      notice: BookingDraftNotice.DURATION_GONE,
    };
  const shownDay = shownDayOf(draft);
  if (time && shownDay && shownDay !== day && shownDay < today)
    return { data: { shownDay: null }, notice: BookingDraftNotice.PAST };
  const isPast =
    !!day &&
    (day < today ||
      (!!time &&
        TimeUtils.localToUtc(`${day}T${time}:00`, location.timezone) <= now));
  return isPast
    ? {
        data: { day: day < today ? null : day, time: null },
        notice: BookingDraftNotice.PAST,
      }
    : null;
}
