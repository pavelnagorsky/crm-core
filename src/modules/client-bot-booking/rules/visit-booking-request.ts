import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PublicCreateBookingDto } from '../../bookings/dto/public-create-booking.dto.js';
import { ResolvedBookingItem } from '../../bookings/interfaces/resolved-booking-item.interface.js';
import { AbonementChoiceMode } from '../../pricing/engine/enums/abonement-choice-mode.enum.js';
import { VisitRequest } from '../interfaces/visit-request.interface.js';

/** The request of the booking page for what the person of the bot has agreed to. */
export function visitBookingRequest(
  visit: VisitRequest,
  who: { firstName: string; lastName: string; phone: string },
  agreed: { idempotencyKey: string; expectedTotal: string },
): PublicCreateBookingDto {
  const isSession = visit.sessionId !== null;
  const abonement = visit.withoutAbonement
    ? { mode: AbonementChoiceMode.NONE as const }
    : undefined;
  return Object.assign(new PublicCreateBookingDto(), {
    ...who,
    ...agreed,
    ...(isSession
      ? { groupSessionId: visit.sessionId }
      : {
          startAt: visit.startAt,
          ...(visit.staffId && { staffId: visit.staffId }),
          ...(visit.preferredStaffIds.length && {
            preferredStaffIds: visit.preferredStaffIds,
          }),
        }),
    ...(visit.bundleId
      ? { bundleId: visit.bundleId }
      : // A class takes its service itself; the line is only for the choice of payment.
        (!isSession || abonement) && {
          items: visit.serviceIds.map((serviceId) => {
            const durationMinutes = visit.durations.find(
              (length) => length.serviceId === serviceId,
            )?.minutes;
            return {
              serviceId,
              ...(durationMinutes && !isSession && { durationMinutes }),
              ...(abonement && { abonement }),
            };
          }),
        }),
    ...(visit.promoCode && { promoCode: visit.promoCode }),
    ...(visit.certificateCode && { certificateCode: visit.certificateCode }),
    ...(visit.forWhom && { notes: `Для кого: ${visit.forWhom}` }),
  });
}

/** The price before the discounts a client sees; null: there are none. */
export function totalBeforeDiscounts(
  items: readonly Pick<
    ResolvedBookingItem,
    'listPrice' | 'discountTotal' | 'abonementAccountId'
  >[],
): string | null {
  const own = items.filter(({ abonementAccountId }) => !abonementAccountId);
  if (!own.some(({ discountTotal }) => discountTotal.gt(0))) return null;
  return MoneyUtils.format(
    own.reduce(
      (sum, { listPrice }) => sum.plus(listPrice),
      new Prisma.Decimal(0),
    ),
  );
}
