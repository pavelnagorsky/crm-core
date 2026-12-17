import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { ReferralInvalidReason } from '../../clients/enums/referral-invalid-reason.enum.js';
import { editTrafficSource } from '../../booking-traffic/rules/traffic-source-edit.rules.js';
import { PriceAdjustmentKind } from '../../pricing/engine/enums/price-adjustment-kind.enum.js';
import { AbonementLineChoice } from '../../pricing/engine/interfaces/abonement-line-choice.interface.js';
import { LineDiscountChoice } from '../../pricing/engine/interfaces/line-discount-choice.interface.js';
import { PromoCodeResult } from '../../pricing/engine/interfaces/promo-code-result.interface.js';
import { ServicePriceAdjustment } from '../../pricing/interfaces/service-price-adjustment.interface.js';
import { CreateBookingDto } from '../dto/create-booking.dto.js';
import { ManualCreateBookingDto } from '../dto/manual-create-booking.dto.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { BookingSelectionRequest } from '../interfaces/booking-selection-request.interface.js';
import { BookingTraffic } from '../interfaces/booking-traffic.interface.js';
import { ResolvedBookingItem } from '../interfaces/resolved-booking-item.interface.js';
import {
  abonementChoiceMap,
  requestedAbonementChoice,
} from './booking-abonement-choice.rules.js';

/** The total the caller agreed to; null when the request sent none. */
export function expectedTotalOf(dto: CreateBookingDto): string | null {
  return 'expectedTotal' in dto && typeof dto.expectedTotal === 'string'
    ? dto.expectedTotal
    : null;
}

/** Payload of PRICE_CHANGED and BOOKING_STAFF_CHANGED: the recounted services. */
export function recountedServices(
  expectedTotal: string | null,
  items: readonly ResolvedBookingItem[],
  promoCode: PromoCodeResult | null,
) {
  const total = items.reduce(
    (sum, item) => sum.plus(item.customPrice ?? item.chargedPrice),
    new Prisma.Decimal(0),
  );
  return {
    expectedTotal,
    total: MoneyUtils.format(total),
    items: items.map((item) => ({
      serviceId: item.serviceId,
      serviceTitle: item.serviceTitle,
      staffId: item.staffId,
      staffName: item.staffName,
      price: MoneyUtils.format(item.customPrice ?? item.chargedPrice),
    })),
    promoCode,
  };
}

/** One of the staff the booking dialog showed (by item) was replaced. */
export function staffChanged(
  preferredStaffIds: readonly string[] | undefined,
  items: readonly ResolvedBookingItem[],
): boolean {
  if (!preferredStaffIds?.length) return false;
  return items.some(
    (item, index) =>
      preferredStaffIds[index] !== undefined &&
      preferredStaffIds[index] !== item.staffId,
  );
}

/** Rules of the promotions among the price layers. */
export function promotionRuleIds(
  adjustments: readonly Pick<ServicePriceAdjustment, 'kind' | 'ruleId'>[],
): (string | null)[] {
  return adjustments
    .filter(
      (adjustment) =>
        (adjustment.kind as string) === PriceAdjustmentKind.PROMOTION,
    )
    .map((adjustment) => adjustment.ruleId);
}

/** Discounts picked per line in the booking dialog; a missing one is AUTO. */
export function discountChoices(
  dto: CreateBookingDto | ManualCreateBookingDto,
): Record<number, LineDiscountChoice> | undefined {
  const items = 'items' in dto ? (dto.items ?? []) : [];
  const choice: Record<number, LineDiscountChoice> = {};
  items.forEach((item, index) => {
    if (item.promotion)
      choice[index] = {
        mode: item.promotion.mode,
        ruleId: item.promotion.ruleId ?? null,
      };
  });
  return Object.keys(choice).length > 0 ? choice : undefined;
}

/** Abonements picked per line (cabinet: any mode; online: AUTO or NONE); missing is AUTO. */
export function abonementChoices(
  dto: BookingSelectionRequest,
  internal: boolean,
): Record<number, AbonementLineChoice> | undefined {
  return abonementChoiceMap(
    (dto.items ?? []).map((item) =>
      internal || item.abonement?.mode !== 'ACCOUNT'
        ? requestedAbonementChoice(item.abonement)
        : undefined,
    ),
  );
}

/** The source staff picked for a manual booking; a detail alone is rejected. */
export function manualTraffic(dto: ManualCreateBookingDto): BookingTraffic {
  const picked = editTrafficSource(
    { source: null, detail: null },
    dto.trafficSource,
    dto.trafficSourceDetail,
  );
  // «Кто порекомендовал» comes only with the REFERRAL source (docs/loyalty-stage2-api.md, section 7).
  if (dto.referredById && picked.source !== TrafficSource.REFERRAL)
    throw new AppException(ErrorCode.REFERRAL_INVALID, HttpStatus.BAD_REQUEST, {
      reason: ReferralInvalidReason.SOURCE,
    });
  return { ...picked, touch: null, referredById: dto.referredById ?? null };
}

/**
 * Status of a new booking without one requested: custom time is past or confirmed, an online
 * request waits for confirmation when the location asks for it.
 */
export function initialBookingStatus(
  isCustomTime: boolean,
  endAt: Date,
  isBookingConfirmationRequired: boolean,
  now: Date,
): BookingStatus {
  if (isCustomTime)
    return endAt.getTime() <= now.getTime()
      ? BookingStatus.COMPLETED
      : BookingStatus.CONFIRMED;
  return isBookingConfirmationRequired
    ? BookingStatus.PENDING
    : BookingStatus.CONFIRMED;
}

/** The cabinet names the stage of every line it sends: a forgotten one must not run lines together. */
export function assertManualStages(
  items: readonly { stage?: number }[] | undefined,
): void {
  if (items?.some((item) => item.stage === undefined))
    throw new AppException(
      ErrorCode.BOOKING_STAGES_INVALID,
      HttpStatus.BAD_REQUEST,
    );
}
