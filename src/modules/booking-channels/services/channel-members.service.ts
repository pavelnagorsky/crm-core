import { ForbiddenException, HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Write } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { LocationService } from '../../location/services/location.service.js';
import { ChannelMembersInput } from '../interfaces/channel-members-input.interface.js';
import { normalizeMembers } from '../rules/channel-members.js';

/** The locations of network pages and widgets: reads and writes of both link tables, and the rights. */
@Injectable()
export class ChannelMembersService {
  constructor(
    private readonly locations: LocationService,
    private readonly db: DatabaseService,
  ) {}

  /** Active members of a page in order, read in the transaction of a write. */
  async pageMemberIds(pageId: string): Promise<string[]> {
    const rows = await this.db.bookingPageLocation.findMany({
      where: { pageId, location: ACTIVE_LOCATION_WHERE },
      orderBy: { sortOrder: 'asc' },
      select: { locationId: true },
    });
    return rows.map((row) => row.locationId);
  }

  async widgetMemberIds(widgetId: string): Promise<string[]> {
    const rows = await this.db.bookingWidgetLocation.findMany({
      where: { widgetId, location: ACTIVE_LOCATION_WHERE },
      orderBy: { sortOrder: 'asc' },
      select: { locationId: true },
    });
    return rows.map((row) => row.locationId);
  }

  /** Writes the members of a page in this order; an empty list leaves none. */
  async replacePageMembers(
    pageId: string,
    locationIds: readonly string[],
  ): Promise<void> {
    requireTransaction();
    await this.db.bookingPageLocation.deleteMany({ where: { pageId } });
    if (locationIds.length > 0)
      await this.db.bookingPageLocation.createMany({
        data: locationIds.map((locationId, sortOrder) => ({
          pageId,
          locationId,
          sortOrder,
        })),
      });
  }

  /** Writes the members of a widget; a widget of one location keeps no rows. */
  async replaceWidgetMembers(
    widgetId: string,
    locationIds: readonly string[],
  ): Promise<void> {
    requireTransaction();
    await this.db.bookingWidgetLocation.deleteMany({ where: { widgetId } });
    if (locationIds.length > 1)
      await this.db.bookingWidgetLocation.createMany({
        data: locationIds.map((locationId, sortOrder) => ({
          widgetId,
          locationId,
          sortOrder,
        })),
      });
  }

  /** Active locations of the brand by id with their names. */
  async activeBrandLocations(brandId: string): Promise<Map<string, string>> {
    const rows = await this.locations.listByBrand(brandId);
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  /** The requested list checked by `normalizeMembers`; 400 BOOKING_CHANNEL_LOCATIONS_INVALID otherwise. */
  normalize(input: ChannelMembersInput): string[] {
    const members = normalizeMembers(input);
    if (!members)
      throw new AppException(
        ErrorCode.BOOKING_CHANNEL_LOCATIONS_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    return members;
  }

  /**
   * 403 unless the token may write booking channels at every one of the locations. A read of the
   * token: safe to repeat in a retried transaction.
   */
  assertCanManage(token: TokenPayloadDto, locationIds: Iterable<string>): void {
    for (const locationId of new Set(locationIds))
      if (!hasPermission(token, Write(Claim.BOOKING_CHANNEL), locationId, true))
        throw new ForbiddenException('Access denied');
  }

  /** Names of the locations in this order, for the audit «Филиалы». */
  namesOf(
    locationIds: readonly string[],
    names: ReadonlyMap<string, string>,
  ): string {
    return locationIds.map((id) => names.get(id) ?? id).join(', ');
  }
}
