import { NotFoundException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingVisitsService } from '../../bookings/visits/services/booking-visits.service.js';
import { CertificatePaymentTargetRef } from '../interfaces/certificate-payment-target-ref.interface.js';
import { CertificatePaymentTarget } from '../interfaces/certificate-payment-target.interface.js';
import { certificateEligibleBase } from '../rules/order-payment-due.rules.js';
import { OrderPersistenceService } from './order-persistence.service.js';

/**
 * The base a certificate may pay in an order or a visit, by the same rules as the payment
 * (PaymentCommand.eligibleBase): for a lookup before the payment, without the order lock.
 */
@Injectable()
export class OrderCertificateTargetService {
  constructor(
    private readonly persistence: OrderPersistenceService,
    private readonly visits: BookingVisitsService,
  ) {}

  /** 404 for an unknown order or booking of the location. */
  find(
    locationId: string,
    ref: CertificatePaymentTargetRef,
  ): Promise<CertificatePaymentTarget> {
    return this.persistence.inTransaction(async (tx) => {
      const bookingId =
        ref.bookingId ??
        (await this.persistence.findBookingIdInTransaction(
          tx,
          locationId,
          ref.orderId!,
        ));
      if (bookingId) return this.forVisit(tx, locationId, bookingId);
      const order = await this.persistence.findInTransaction(
        tx,
        locationId,
        ref.orderId!,
      );
      return {
        base: certificateEligibleBase(order, null),
        clientId: order.clientId,
      };
    });
  }

  private async forVisit(
    tx: Prisma.TransactionClient,
    locationId: string,
    bookingId: string,
  ): Promise<CertificatePaymentTarget> {
    // FOR SHARE keeps the visit services stable while the order is read.
    const visit = await this.visits.lockForOrder(tx, locationId, bookingId);
    const facts = await this.visits.pricingFacts(tx, locationId, bookingId);
    const order = await this.persistence.findForBookingInTransaction(
      tx,
      locationId,
      bookingId,
    );
    if (!visit || !facts) throw new NotFoundException('Booking not found');
    // A visit without an order yet has no products: its services are the whole base.
    const base = order
      ? certificateEligibleBase(order, visit.servicesDue)
      : { services: visit.servicesDue, products: MoneyUtils.decimal(0) };
    return { base, clientId: facts.clientId };
  }
}
