import { Injectable } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { OrderCaption } from '../interfaces/order-caption.interface.js';

/**
 * Short captions of orders, read-only. Lists of other modules (stock movements) name the
 * order that caused a row; they take this service instead of the orders module.
 */
@Injectable()
export class OrderCaptionsService {
  constructor(private readonly db: DatabaseService) {}

  /** One query for any number of orders. An order that is not found is absent. */
  async findCaptions(
    orderIds: readonly string[],
  ): Promise<Map<string, OrderCaption>> {
    if (orderIds.length === 0) return new Map();
    const rows = await this.db.order.findMany({
      where: { id: { in: [...new Set(orderIds)] } },
      select: {
        id: true,
        number: true,
        bookingId: true,
        clientName: true,
        status: true,
      },
    });
    return new Map(
      rows.map((row) => [
        row.id,
        {
          orderId: row.id,
          number: row.number,
          bookingId: row.bookingId,
          clientName: row.clientName,
          voided: row.status === OrderStatus.VOIDED,
        },
      ]),
    );
  }
}
