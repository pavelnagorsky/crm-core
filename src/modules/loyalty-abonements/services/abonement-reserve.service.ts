import { Injectable } from '@nestjs/common';
import { BookingStatus, LoyaltyEntryKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AbonementHeldItem } from '../interfaces/abonement-held-item.interface.js';
import {
  heldItems,
  netVisitsByItem,
  reservedByCounter,
} from '../rules/abonement-reserve.rules.js';

/**
 * The visits of abonements held by bookings (docs/loyalty-stage3-api.md, section 5, «Резерв»),
 * across all locations of the brand. Reads booking items by their abonement columns only: the
 * abonement side of an item belongs to this domain (the reserve, the write-off), the booking
 * itself stays the bookings module's.
 */
@Injectable()
export class AbonementReserveService {
  constructor(private readonly db: DatabaseService) {}

  /** Items holding visits of these abonements, earliest first. */
  async held(
    accountIds: readonly string[],
    db: Prisma.TransactionClient = this.db,
  ): Promise<AbonementHeldItem[]> {
    const ids = [...new Set(accountIds)];
    if (!ids.length) return [];
    const items = await db.bookingItem.findMany({
      where: {
        abonementAccountId: { in: ids },
        abonementCounterId: { not: null },
        booking: { deletedAt: null, status: { not: BookingStatus.CANCELLED } },
      },
      select: {
        id: true,
        bookingId: true,
        abonementAccountId: true,
        abonementCounterId: true,
        startAt: true,
        serviceTitle: true,
        staffName: true,
        location: { select: { name: true } },
        booking: { select: { status: true } },
        abonementNoShow: { select: { writesOff: true } },
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
    if (!items.length) return [];
    const lines = await db.loyaltyEntry.findMany({
      where: {
        bookingItemId: { in: items.map((item) => item.id) },
        kind: {
          in: [LoyaltyEntryKind.VISIT, LoyaltyEntryKind.VISIT_REVERSAL],
        },
      },
      select: { bookingItemId: true, kind: true },
    });
    return heldItems(
      items.map((item) => ({
        bookingItemId: item.id,
        bookingId: item.bookingId,
        accountId: item.abonementAccountId!,
        counterId: item.abonementCounterId!,
        startAt: item.startAt,
        status: item.booking.status,
        serviceTitle: item.serviceTitle,
        staffName: item.staffName,
        locationName: item.location.name,
        noShowWritesOff: item.abonementNoShow?.writesOff ?? null,
      })),
      netVisitsByItem(lines),
    );
  }

  /** Held visits by counter id. */
  async reserved(
    accountIds: readonly string[],
    db: Prisma.TransactionClient = this.db,
  ): Promise<Map<string, number>> {
    return reservedByCounter(await this.held(accountIds, db));
  }
}
