import { Injectable } from '@nestjs/common';
import {
  Prisma,
  RenewalConsent,
  SavedCard,
  SubscriptionPayment,
} from '@prisma/client';
import { DatabaseService } from '../../../../../database/database.service.js';
import { AttemptWithPayment } from '../interfaces/attempt-with-payment.interface.js';
import { AttemptWithCard } from '../interfaces/attempt-with-card.interface.js';

type Tx = Prisma.TransactionClient;

/** Owns RenewalAttempt: the charges of saved cards. */
@Injectable()
export class RenewalAttemptService {
  constructor(private readonly db: DatabaseService) {}

  /** Of the paid period that ends at `periodEnd`, the oldest first. */
  findOfPeriod(
    { subscriptionId, purpose }: RenewalConsent,
    periodEnd: Date,
    tx: Tx = this.db,
  ): Promise<AttemptWithPayment[]> {
    return tx.renewalAttempt.findMany({
      where: { subscriptionId, purpose, periodEnd },
      include: {
        payment: {
          select: { status: true, operations: { select: { state: true } } },
        },
      },
      orderBy: { number: 'asc' },
    });
  }

  findByPayment(
    paymentId: string,
    tx: Tx = this.db,
  ): Promise<AttemptWithCard | null> {
    return tx.renewalAttempt.findUnique({
      where: { paymentId },
      include: { card: true, consent: true },
    });
  }

  async create(
    { id: consentId, subscriptionId, purpose }: RenewalConsent,
    card: SavedCard,
    payment: SubscriptionPayment,
    { periodEnd, number }: { periodEnd: Date; number: number },
    tx: Tx,
    now: Date,
  ): Promise<void> {
    await tx.renewalAttempt.create({
      data: {
        subscriptionId,
        consentId,
        cardId: card.id,
        purpose,
        periodEnd,
        number,
        paymentId: payment.id,
        createdAt: now,
      },
    });
  }

  async planRetry(id: string, retryAt: Date | null, tx: Tx): Promise<void> {
    await tx.renewalAttempt.update({ where: { id }, data: { retryAt } });
  }
}
