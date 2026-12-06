import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { BookingAbonementItems } from '../../interfaces/booking-abonement-items.interface.js';

type Db = Prisma.TransactionClient;

/** Read models of bookings for abonements. Read-only. */
@Injectable()
export class BookingAbonementReadService {
  constructor(private readonly db: DatabaseService) {}

  /** The booking (deleted ones too) and its items in order; null when gone. */
  async findWithItems(
    bookingId: string,
    db: Db = this.db,
  ): Promise<BookingAbonementItems | null> {
    const booking = await db.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        locationId: true,
        status: true,
        deletedAt: true,
        location: { select: { brandId: true } },
        items: {
          select: {
            id: true,
            locationId: true,
            startAt: true,
            abonementAccountId: true,
            abonementCounterId: true,
            abonementVisitPrice: true,
            abonementNoShow: { select: { writesOff: true } },
          },
          orderBy: [{ sortOrder: 'asc' }, { startAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!booking) return null;
    return {
      id: booking.id,
      brandId: booking.location.brandId,
      locationId: booking.locationId,
      status: booking.status,
      deletedAt: booking.deletedAt,
      items: booking.items.map((item) => ({
        id: item.id,
        locationId: item.locationId,
        startAt: item.startAt,
        abonementAccountId: item.abonementAccountId,
        abonementCounterId: item.abonementCounterId,
        abonementVisitPrice: item.abonementVisitPrice,
        noShowWritesOff: item.abonementNoShow?.writesOff ?? null,
      })),
    };
  }

  /** List prices of items by item id; an item that is gone is missing from the map. */
  async itemListPrices(
    itemIds: readonly string[],
  ): Promise<Map<string, Prisma.Decimal>> {
    if (!itemIds.length) return new Map();
    const items = await this.db.bookingItem.findMany({
      where: { id: { in: [...itemIds] } },
      select: { id: true, listPrice: true },
    });
    return new Map(items.map((item) => [item.id, item.listPrice]));
  }
}
