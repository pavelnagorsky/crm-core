import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { StaffNotificationPage } from '../interfaces/staff-notification-page.interface.js';
import { StaffNotificationUnread } from '../interfaces/staff-notification-unread.interface.js';
import {
  decodeStaffNotificationCursor,
  encodeStaffNotificationCursor,
} from '../rules/staff-notification-cursor.rules.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';
import { StaffNotificationService } from './staff-notification.service.js';

/**
 * The bell: the feed of a location, unread counts, marking read. Rows of the whole brand
 * (`locationId` null) show in every location of it and are read once.
 */
@Injectable()
export class StaffNotificationFeedService {
  constructor(
    private readonly rows: StaffNotificationService,
    private readonly reader: StaffNoticeReader,
  ) {}

  async page(
    userId: string,
    locationId: string,
    cursor: string | undefined,
    limit: number,
  ): Promise<StaffNotificationPage> {
    const after = cursor ? decodeStaffNotificationCursor(cursor) : null;
    if (cursor && !after) throw new BadRequestException('Invalid cursor');
    const brandId = await this.brandOf(locationId);
    if (!brandId) return { items: [], nextCursor: null };
    const rows = await this.rows.feed(
      userId,
      locationId,
      brandId,
      after,
      limit + 1,
    );
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return {
      items,
      nextCursor:
        rows.length > limit && last?.deliveredAt
          ? encodeStaffNotificationCursor({
              deliveredAt: last.deliveredAt,
              id: last.id,
            })
          : null,
    };
  }

  /** Per location: its own rows and, in `total`, with the rows of its brand. */
  async unread(
    userId: string,
    locationIds: string[],
  ): Promise<StaffNotificationUnread[]> {
    if (!locationIds.length) return [];
    const brands = await this.reader.locationBrands(locationIds);
    const counts = await this.rows.unread(userId, locationIds, [
      ...new Set(brands.values()),
    ]);
    return locationIds.flatMap((locationId) => {
      const count = counts.byLocation.get(locationId) ?? 0;
      const brandId = brands.get(locationId);
      const total = count + (brandId ? (counts.byBrand.get(brandId) ?? 0) : 0);
      return total ? [{ locationId, count, total }] : [];
    });
  }

  async markRead(
    userId: string,
    locationId: string,
    id: string,
  ): Promise<void> {
    const brandId = await this.brandOf(locationId);
    if (
      !brandId ||
      !(await this.rows.markRead(userId, locationId, brandId, id, new Date()))
    )
      throw new AppException(
        ErrorCode.STAFF_NOTIFICATION_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
  }

  async markAllRead(
    userId: string,
    locationId: string,
    before: Date,
  ): Promise<void> {
    const brandId = await this.brandOf(locationId);
    if (!brandId) return;
    await this.rows.markAllRead(
      userId,
      locationId,
      brandId,
      before,
      new Date(),
    );
  }

  private async brandOf(locationId: string): Promise<string | null> {
    return (
      (await this.reader.locationBrands([locationId])).get(locationId) ?? null
    );
  }
}
