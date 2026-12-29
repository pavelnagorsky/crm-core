import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  Prisma,
  ProviderOperation,
  RenewalStopReason,
  SavedCard,
  Subscription,
} from '@prisma/client';
import { DatabaseService } from '../../../../../database/database.service.js';
import { OnlineTransaction } from '../../online/interfaces/online-transaction.interface.js';
import { SavedCardCipher } from './saved-card-cipher.service.js';

type Tx = Prisma.TransactionClient;

/** Owns SavedCard: one that works for a business. */
@Injectable()
export class SavedCardService {
  constructor(
    private readonly db: DatabaseService,
    private readonly cipher: SavedCardCipher,
  ) {}

  findWorking(
    subscriptionId: string,
    tx: Tx = this.db,
  ): Promise<SavedCard | null> {
    return tx.savedCard.findFirst({
      where: { subscriptionId, revokedAt: null },
    });
  }

  /** The card that has just paid takes the place of the one before. Null: the provider has not given it. */
  async keep(
    { id: subscriptionId }: Pick<Subscription, 'id'>,
    userId: string,
    {
      providerCode,
      providerAccount,
      isTest,
    }: Pick<ProviderOperation, 'providerCode' | 'providerAccount' | 'isTest'>,
    { savedCardRef, card }: OnlineTransaction,
    tx: Tx,
    now: Date,
  ): Promise<SavedCard | null> {
    if (!savedCardRef) return null;
    await this.revoke(subscriptionId, RenewalStopReason.REPLACED, tx, now);
    const id = randomUUID();
    return tx.savedCard.create({
      data: {
        id,
        subscriptionId,
        userId,
        providerCode,
        providerAccount,
        isTest,
        token: this.cipher.encrypt(savedCardRef, id),
        brand: card?.brand,
        last4: card?.last4,
        expiresMonth: card?.expiresMonth,
        expiresYear: card?.expiresYear,
        createdAt: now,
      },
    });
  }

  /** Nothing is left to charge it with. */
  async revoke(
    subscriptionId: string,
    revokeReason: RenewalStopReason,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    await tx.savedCard.updateMany({
      where: { subscriptionId, revokedAt: null },
      data: { token: null, revokedAt: now, revokeReason },
    });
  }

  /** The secret for the provider; null: the card has been deleted. */
  tokenOf({ id, token }: SavedCard): string | null {
    return token && this.cipher.decrypt(token, id);
  }
}
