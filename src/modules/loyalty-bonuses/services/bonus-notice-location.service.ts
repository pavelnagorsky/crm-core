import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { BrandBonusLocale } from '../program/interfaces/brand-bonus-locale.interface.js';
import { LoyaltyPurchasesService } from './loyalty-purchases.service.js';

type Tx = Prisma.TransactionClient;

/**
 * The location a bonus notice goes from (docs/loyalty-stage2-api.md, section 12): the location of
 * the client's last active purchase; without purchases the location of their first booking; then
 * the oldest active location of the brand. Only active locations send. The event carries it as its
 * `locationId`, so the notice subscriber never looks it up again.
 */
@Injectable()
export class BonusNoticeLocationService {
  constructor(
    private readonly purchases: LoyaltyPurchasesService,
    private readonly clients: ClientsService,
    private readonly bookings: BookingsFacade,
  ) {}

  async locationFor(
    tx: Tx,
    brandId: string,
    clientId: string,
    locale: BrandBonusLocale,
  ): Promise<string | null> {
    const active = new Set(locale.locationIds);
    const last = await this.purchases.lastActiveLocationId(tx, brandId, clientId);
    if (last && active.has(last)) return last;
    const client = await this.clients.findById(clientId).catch((error) => {
      if (error instanceof NotFoundException) return null;
      throw error;
    });
    const first = client?.acquisitionBookingId
      ? await this.bookings.findIncludingDeleted(tx, client.acquisitionBookingId)
      : null;
    if (first && active.has(first.locationId)) return first.locationId;
    return locale.locationIds[0] ?? null;
  }
}
