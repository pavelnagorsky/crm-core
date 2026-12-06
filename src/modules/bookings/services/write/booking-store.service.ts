import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingCreationRequest } from '../../interfaces/booking-creation-request.interface.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { NewBookingWrite } from '../../interfaces/new-booking-write.interface.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingPaymentService } from './booking-payment.service.js';

/**
 * Writes of a new booking: the idempotency lookup and the booking with its items, its event,
 * the sale of a completed visit, its draft products and its payment, in the caller's
 * transaction.
 */
@Injectable()
export class BookingStore {
  constructor(
    private readonly db: DatabaseService,
    private readonly orders: OrdersFacade,
    private readonly bookingPayment: BookingPaymentService,
    private readonly events: BookingEventsService,
  ) {}

  /**
   * The booking a request key already made: null when none, 409 BOOKING_IDEMPOTENCY_CONFLICT
   * when the key went with another request or its booking was deleted.
   */
  async findReplay(
    locationId: string,
    request: BookingCreationRequest,
    tx?: Prisma.TransactionClient,
  ): Promise<BookingWithItems | null> {
    const existing = await (tx ?? this.db).booking.findUnique({
      where: {
        locationId_idempotencyKey: {
          locationId,
          idempotencyKey: request.idempotencyKey,
        },
      },
      include: bookingWithItemsInclude,
    });
    if (!existing) return null;
    if (
      existing.creationRequestHash !== request.creationRequestHash ||
      existing.deletedAt
    )
      throw new AppException(
        ErrorCode.BOOKING_IDEMPOTENCY_CONFLICT,
        HttpStatus.CONFLICT,
      );
    return existing;
  }

  async insert(
    tx: Prisma.TransactionClient,
    write: NewBookingWrite,
  ): Promise<BookingWithItems> {
    const { prepared, client, items, admission, request } = write;
    const { locationId, attribution, traffic, actor } = prepared;
    const status = admission?.unverified
      ? BookingStatus.PENDING
      : prepared.status;
    const booking = await tx.booking.create({
      data: {
        locationId,
        clientId: client.id,
        startAt: prepared.startAt,
        endAt: prepared.endAt,
        executionMode: prepared.executionMode,
        bundleId: prepared.bundleId,
        status,
        channel: attribution.channel,
        trafficSource: traffic.source,
        trafficSourceDetail: traffic.detail,
        // Written once with an online booking: the evidence behind its source.
        trafficTouch: traffic.touch ? { create: traffic.touch } : undefined,
        isCustomTime: prepared.isCustomTime,
        notifyClient: prepared.notifyClient,
        bookingPageId: attribution.bookingPageId,
        bookingWidgetId: attribution.bookingWidgetId,
        clientFirstName: client.firstName,
        clientLastName: client.lastName,
        clientPhone: client.phone,
        clientEmail: client.email,
        notes: prepared.notes,
        internalNotes: prepared.internalNotes,
        promoCode: write.promoCode,
        certificateCode: prepared.certificateCode,
        phoneUnverified: admission?.unverified ?? false,
        requestIp: admission?.requestIp ?? null,
        idempotencyKey: request?.idempotencyKey ?? null,
        creationRequestHash: request?.creationRequestHash ?? null,
        items: {
          create: items.map((item) => ({
            locationId,
            serviceId: item.serviceId,
            staffId: item.staffId,
            sortOrder: item.sortOrder,
            startAt: item.startAt,
            endAt: item.endAt,
            serviceTitle: item.serviceTitle,
            serviceDuration: item.serviceDuration,
            basePrice: item.basePrice,
            staffPrice: item.staffPrice,
            listPrice: item.listPrice,
            discountTotal: item.discountTotal,
            chargedPrice: item.chargedPrice,
            customPrice: item.customPrice,
            priceAdjustments: { create: item.priceAdjustments },
            discountChoice: item.discountChoice,
            discountChoiceRuleId: item.discountChoiceRuleId,
            abonementChoice: item.abonementChoice,
            abonementAccountId: item.abonementAccountId,
            abonementCounterId: item.abonementCounterId,
            abonementVisitPrice: item.abonementVisitPrice,
            staffName: item.staffName,
          })),
        },
      },
      include: bookingWithItemsInclude,
    });
    // Where the client came from follows `booking.created` (clients.acquisition subscriber).
    await this.events.created(
      tx,
      booking,
      // Online, the client booked themselves.
      actor ?? {
        name: [client.firstName, client.lastName]
          .filter((part) => part.trim())
          .join(' '),
        role: AuditActorRole.CLIENT,
      },
      prepared.currency,
      prepared.bundleTitle,
    );
    const operationActor = actor ?? {
      name: 'System',
      role: AuditActorRole.SYSTEM,
    };
    if (status === BookingStatus.COMPLETED)
      await this.orders.syncForBooking(tx, booking, operationActor);
    if (prepared.products.length > 0) {
      const added = await this.orders.addDraftProductsToBookingOrder(
        booking,
        prepared.products,
        operationActor,
        tx,
        prepared.canOverridePrice,
      );
      await this.orders.publishDraftProductsAdded(tx, added, operationActor);
    }
    if (!prepared.paymentPlan) return booking;
    const payment = await this.bookingPayment.applyLocked(
      tx,
      booking,
      prepared.paymentPlan,
      operationActor,
    );
    return payment.booking;
  }
}
