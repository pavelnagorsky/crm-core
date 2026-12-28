import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientVisitsReadService } from '../../bookings/services/read/client-visits-read.service.js';
import {
  UPCOMING_SESSIONS,
  UPCOMING_VISITS,
  VISITS_A_DAY,
} from '../constants/client-bot-booking.constants.js';
import { VisitLimit } from '../enums/visit-limit.enum.js';

/** How much one person books in the bots of a business. */
@Injectable()
export class BotVisitLimits {
  constructor(private readonly visits: ClientVisitsReadService) {}

  /** In the transaction of the booking, step 6 of «Lock order» in CLAUDE.md. */
  async admit(
    tx: Prisma.TransactionClient,
    who: { brandId: string; clientId: string | null; phone: string },
    isSession: boolean,
  ): Promise<void> {
    // Both ways the visits are counted: two chats may book for one card from different phones.
    await AdvisoryLock.xact(tx, 'client-bot-booking', who.brandId, who.phone);
    if (who.clientId)
      await AdvisoryLock.xact(tx, 'client-bot-booking', who.clientId);
    const { lastDay, upcoming, upcomingSessions } = await this.visits.botVisits(
      tx,
      who,
    );
    const limit = isSession
      ? upcomingSessions >= UPCOMING_SESSIONS && VisitLimit.SESSIONS
      : (upcoming >= UPCOMING_VISITS && VisitLimit.UPCOMING) ||
        (lastDay >= VISITS_A_DAY && VisitLimit.DAY);
    if (limit)
      throw new AppException(
        ErrorCode.CLIENT_BOT_VISIT_LIMIT,
        HttpStatus.CONFLICT,
        { limit },
      );
  }
}
