import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { StaffNotificationPage } from '../interfaces/staff-notification-page.interface.js';
import { StaffNotificationUnread } from '../interfaces/staff-notification-unread.interface.js';
import {
  decodeStaffNotificationCursor,
  encodeStaffNotificationCursor,
} from '../rules/staff-notification-cursor.rules.js';
import { StaffNotificationService } from './staff-notification.service.js';

/** The bell: the feed of a location, unread counts, marking read. */
@Injectable()
export class StaffNotificationFeedService {
  constructor(private readonly rows: StaffNotificationService) {}

  async page(
    userId: string,
    locationId: string,
    cursor: string | undefined,
    limit: number,
  ): Promise<StaffNotificationPage> {
    const after = cursor ? decodeStaffNotificationCursor(cursor) : null;
    if (cursor && !after) throw new BadRequestException('Invalid cursor');
    const rows = await this.rows.feed(userId, locationId, after, limit + 1);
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

  unread(
    userId: string,
    locationIds: string[],
  ): Promise<StaffNotificationUnread[]> {
    return this.rows.unread(userId, locationIds);
  }

  async markRead(
    userId: string,
    locationId: string,
    id: string,
  ): Promise<void> {
    if (!(await this.rows.markRead(userId, locationId, id, new Date())))
      throw new AppException(
        ErrorCode.STAFF_NOTIFICATION_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
  }

  markAllRead(userId: string, locationId: string, before: Date): Promise<void> {
    return this.rows.markAllRead(userId, locationId, before, new Date());
  }
}
