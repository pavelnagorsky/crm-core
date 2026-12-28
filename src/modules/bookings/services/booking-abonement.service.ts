import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { PhoneTokenService } from '../../phone-verification/services/phone-token.service.js';
import { AbonementUnusableReason } from '../../pricing/engine/enums/abonement-unusable-reason.enum.js';
import { AbonementNotApplicable } from '../../pricing/interfaces/abonement-not-applicable.interface.js';
import { AbonementCreateHold } from '../interfaces/abonement-create-hold.interface.js';
import { BookingItemAbonement } from '../interfaces/booking-item-abonement.interface.js';
import { ResolvedBookingItem } from '../interfaces/resolved-booking-item.interface.js';

/**
 * Abonement visits of booking writes (docs/loyalty-stage3-api.md, section 5): the phone token
 * that opens abonements online, and the re-check of the reserve under the account locks.
 */
@Injectable()
export class BookingAbonementService {
  private readonly logger = new Logger(BookingAbonementService.name);

  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly phoneTokens: PhoneTokenService,
  ) {}

  /**
   * Online, abonements are personal data: they apply only with a phone token of the same
   * number as the booking phone. A missing, forged or expired token, or one of another brand, is
   * no token.
   */
  async phoneTokenMatches(
    token: string | null | undefined,
    phone: string | null | undefined,
    brandId: string,
  ): Promise<boolean> {
    if (!token || !phone?.trim()) return false;
    try {
      return (
        (await this.phoneTokens.resolve(token, brandId)) === phone.trim()
      );
    } catch (error) {
      this.logger.debug(`phone token not accepted: ${String(error)}`);
      return false;
    }
  }

  /**
   * In the booking transaction, under the location lock: locks every abonement of the client
   * (FOR UPDATE, id order), reads their reserve again and prices the items with it. Null when
   * the items keep their abonements. Otherwise the new items: an ACCOUNT pick that lost its
   * visit is 409 ABONEMENT_NOT_APPLICABLE (NO_FREE_VISITS), an AUTO line goes to another
   * abonement or to its price and `onRepriced` checks the total (PRICE_CHANGED).
   */
  async holdForCreate(
    tx: Prisma.TransactionClient,
    hold: AbonementCreateHold,
  ): Promise<ResolvedBookingItem[] | null> {
    const { scheduled, context, clientId } = hold;
    const accountIds = (context.abonements ?? []).map(
      (entry) => entry.accountId,
    );
    if (
      clientId === null ||
      accountIds.length === 0 ||
      !scheduled.items.some((item) => item.abonementCounterId !== null)
    )
      return null;
    await this.loyalty.lockAbonementAccounts(tx, accountIds);
    const fresh = await this.loyalty.abonementsFor(hold.brandId, clientId, {
      tx,
    });
    const again = scheduled.reprice({ ...context, abonements: fresh });
    const same = again.items.every(
      (item, index) =>
        item.abonementCounterId === scheduled.items[index].abonementCounterId,
    );
    if (same) return null;
    hold.onRepriced(again);
    return again.items;
  }

  /**
   * In an edit transaction: locks the abonements the items will go by and checks that each
   * counter still has a visit for every item of this booking on it (its own items do not
   * count in the reserve). Otherwise 409 ABONEMENT_NOT_APPLICABLE (NO_FREE_VISITS).
   */
  async holdForEdit(
    tx: Prisma.TransactionClient,
    booking: { id: string; brandId: string; clientId: string | null },
    items: readonly Pick<
      BookingItemAbonement,
      'abonementAccountId' | 'abonementCounterId'
    >[],
  ): Promise<void> {
    const used = items.filter(
      (item) => item.abonementAccountId !== null && item.abonementCounterId,
    );
    if (used.length === 0 || booking.clientId === null) return;
    await this.loyalty.lockAbonementAccounts(
      tx,
      used.map((item) => item.abonementAccountId as string),
    );
    const fresh = await this.loyalty.abonementsFor(
      booking.brandId,
      booking.clientId,
      { tx, excludeBookingId: booking.id },
    );
    const free = new Map(
      fresh.flatMap((entry) =>
        entry.counters.map(
          (counter) =>
            [counter.counterId, counter.balance - counter.reserved] as const,
        ),
      ),
    );
    items.forEach((item, lineIndex) => {
      if (item.abonementAccountId === null || !item.abonementCounterId) return;
      const counterId = item.abonementCounterId;
      const left = (free.get(counterId) ?? 0) - 1;
      free.set(counterId, left);
      if (left >= 0) return;
      const payload: AbonementNotApplicable = {
        lineIndex,
        accountId: item.abonementAccountId as string,
        reason: AbonementUnusableReason.NO_FREE_VISITS,
      };
      throw new AppException(
        ErrorCode.ABONEMENT_NOT_APPLICABLE,
        HttpStatus.CONFLICT,
        payload,
      );
    });
  }
}
