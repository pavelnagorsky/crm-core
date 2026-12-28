import { createHash } from 'node:crypto';
import { PublicCreateBookingDto } from '../dto/public-create-booking.dto.js';
import { ResolvedBookingChannel } from '../interfaces/resolved-booking-channel.interface.js';

/** Hash guest intent before resolving mutable prices, client profiles or available staff. */
export function bookingRequestHash(
  locationId: string,
  dto: PublicCreateBookingDto,
  attribution: ResolvedBookingChannel,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        locationId,
        channel: attribution.channel,
        bookingPageId: attribution.bookingPageId,
        bookingWidgetId: attribution.bookingWidgetId,
        clientBotId: attribution.clientBotId,
        bundleId: dto.bundleId ?? null,
        partySize: dto.partySize ?? 1,
        serviceIds: dto.items?.length
          ? dto.items.map((item) => item.serviceId)
          : dto.serviceIds?.length
            ? dto.serviceIds
            : dto.serviceId
              ? [dto.serviceId]
              : [],
        // «Оплатить отдельно» changes the price the guest agreed to.
        abonements: (dto.items ?? []).map(
          (item) => item.abonement?.mode ?? null,
        ),
        groupSessionId: dto.groupSessionId ?? null,
        startAt: dto.groupSessionId ? null : dto.startAt,
        staffId: dto.staffId ?? null,
        staffAssignments: (dto.staffAssignments ?? [])
          .map(({ serviceId, staffId }) => ({
            serviceId,
            staffId: staffId ?? null,
          }))
          .sort(
            (a, b) =>
              a.serviceId.localeCompare(b.serviceId) ||
              (a.staffId ?? '').localeCompare(b.staffId ?? ''),
          ),
        firstName: dto.firstName.trim(),
        lastName: dto.lastName?.trim() || null,
        phone: dto.phone.trim(),
        email: dto.email ?? null,
        notes: dto.notes ?? null,
        expectedTotal: dto.expectedTotal,
        preferredStaffIds: dto.preferredStaffIds ?? null,
        // The code changes the discount and so the price the guest agreed to.
        promoCode: dto.promoCode ?? null,
        // The certificate the guest named is part of the request they confirmed.
        certificateCode: dto.certificateCode?.trim() || null,
      }),
    )
    .digest('hex');
}
