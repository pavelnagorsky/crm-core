import { Injectable } from '@nestjs/common';
import { Client, Prisma, TeamBookingDraft } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { phoneText } from '../../../shared/phone/phone-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { validateDto } from '../../../shared/validation/validate-dto.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { BookingCommands } from '../../bookings/booking-commands.js';
import { ManualCreateBookingDto } from '../../bookings/dto/manual-create-booking.dto.js';
import { BookingCreateDraft } from '../../bookings/interfaces/booking-create-draft.interface.js';
import { ManualCreateOptions } from '../../bookings/interfaces/manual-create-options.interface.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { ClientFinderService } from '../../clients/finder/services/client-finder.service.js';
import { ClientPhoneAccessService } from '../../clients/finder/services/client-phone-access.service.js';
import { DraftCheckStepDto } from '../dto/draft-check-step.dto.js';
import { BookingDraftNotice } from '../enums/booking-draft-notice.enum.js';
import { ClientHears } from '../enums/client-hears.enum.js';
import { DraftContext } from '../interfaces/draft-context.interface.js';
import {
  chosenServices,
  isHourly,
  offeredServices,
  performersOf,
} from '../rules/draft-services.js';

/** The step «Проверка» and the booking itself, by the rules of the booking window of the cabinet. */
@Injectable()
export class DraftChecks {
  constructor(
    private readonly commands: BookingCommands,
    private readonly notifications: ClientNotificationsFacade,
    private readonly finder: ClientFinderService,
    private readonly phones: ClientPhoneAccessService,
  ) {}

  /** The booking as it would be written now; an error of the domain when it would not. */
  prepare(
    draft: TeamBookingDraft,
    context: DraftContext,
  ): Promise<BookingCreateDraft> {
    return this.commands.draftManual(...this.request(draft, context));
  }

  /** The id of the booking; the same one for a repeated press. */
  async save(draft: TeamBookingDraft, context: DraftContext): Promise<string> {
    const { booking } = await this.commands.createManualOutcome(
      ...this.request(draft, context, {
        preferredStaffIds: draft.staffIds,
        expectedTotal: draft.total?.toFixed(2),
        idempotencyKey: draft.idempotencyKey,
      }),
    );
    return booking.id;
  }

  /** The booking the draft has made already, when its press was not told so. */
  made({
    locationId,
    idempotencyKey,
  }: TeamBookingDraft): Promise<string | null> {
    return this.commands.madeWithKey(locationId, idempotencyKey);
  }

  async view(
    draft: TeamBookingDraft,
    prepared: BookingCreateDraft,
    client: Client | null,
    context: DraftContext,
  ): Promise<DraftCheckStepDto> {
    const { location, now, catalog, ownStaffId, token } = context;
    const [notice, phone] = await Promise.all([
      this.notifications.expectedNotice(
        null,
        { ...prepared, id: null, clientId: prepared.client.id, updatedAt: now },
        now,
      ),
      client &&
        this.finder.phone(
          client.id,
          await this.phones.reach(token, location.brandId),
        ),
    ]);
    const services = chosenServices(catalog, draft.serviceIds);
    const money = (amount: Prisma.Decimal | string) =>
      MoneyUtils.formatCurrency(MoneyUtils.format(amount), location.currency);
    return {
      endTime: TimeUtils.zonedDateTimeStr(
        prepared.endAt,
        location.timezone,
      ).slice(11, 16),
      lines: prepared.items.map((item) => ({
        title: item.serviceTitle,
        staff: item.staffName,
        price: money(item.chargedPrice),
      })),
      total: money(prepared.total),
      phone:
        phone ??
        (draft.clientPhone
          ? { text: phoneText(draft.clientPhone), whole: true }
          : null),
      typedName: client && draft.clientName,
      banned: !!prepared.client.bannedAt,
      clientHears:
        (notice?.channel && ClientHears[notice.channel]) ??
        (notice?.email ? ClientHears.EMAIL : null),
      canAddService:
        offeredServices(catalog, draft.staffId, services).length > 0,
      canChooseStaff:
        !ownStaffId && performersOf(catalog, draft.serviceIds).length > 1,
      canChooseDuration: services.some(isHourly),
    };
  }

  private request(
    draft: TeamBookingDraft,
    { location, token, ownStaffId, catalog }: DraftContext,
    extra: Record<string, unknown> = {},
  ): Parameters<BookingCommands['createManualOutcome']> {
    const options: ManualCreateOptions = {
      ownStaffId,
      canOverridePrice: false,
      canAdjustStock: false,
    };
    return [
      location.id,
      validateDto(ManualCreateBookingDto, {
        ...clientOf(draft),
        startAt: `${draft.day}T${draft.time}:00`,
        items: chosenServices(catalog, draft.serviceIds).map(
          (service, stage) => ({
            serviceId: service.id,
            stage,
            ...(draft.staffId && { staffId: draft.staffId }),
            ...(isHourly(service) &&
              draft.durationMinutes && {
                durationMinutes: draft.durationMinutes,
              }),
          }),
        ),
        ...extra,
      }),
      auditActorFromToken(token, location.id),
      options,
    ];
  }
}

/** Null: it is not about the time, the person or the price. */
export function refusalOf(error: unknown): BookingDraftNotice | null {
  if (!(error instanceof AppException)) return null;
  switch (error.errorCode) {
    case ErrorCode.BOOKING_SLOT_UNAVAILABLE.code:
    case ErrorCode.BOOKING_NO_STAFF_AVAILABLE.code:
      return BookingDraftNotice.TAKEN;
    case ErrorCode.PRICE_CHANGED.code:
      return BookingDraftNotice.PRICE;
    case ErrorCode.BOOKING_STAFF_CHANGED.code:
      return BookingDraftNotice.STAFF;
    default:
      return null;
  }
}

/** «Анна Ковалёва»: the first word is the name, as in the cabinet. */
function clientOf(draft: TeamBookingDraft): Record<string, unknown> {
  if (draft.clientId) return { clientId: draft.clientId };
  if (draft.isAnonymous) return { anonymous: true };
  const [firstName, ...lastName] = draft.clientName!.split(' ');
  return {
    firstName,
    lastName: lastName.join(' ') || undefined,
    phone: draft.clientPhone,
  };
}
