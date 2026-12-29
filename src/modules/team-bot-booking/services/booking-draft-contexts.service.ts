import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { TelegramChatAccess } from '../../telegram/services/telegram-chat-access.service.js';
import { DraftContext } from '../interfaces/draft-context.interface.js';
import { DraftCatalogs } from './draft-catalogs.service.js';

/** The rights of the person and what the location offers now. */
@Injectable()
export class BookingDraftContexts {
  constructor(
    private readonly locations: LocationService,
    private readonly access: BookingAccessService,
    private readonly chat: TelegramChatAccess,
    private readonly catalogs: DraftCatalogs,
  ) {}

  /** 403 without the right to book in the location, 409 for a closed business. */
  async load(
    locationId: string,
    token: TokenPayloadDto,
    now: Date,
  ): Promise<DraftContext> {
    const location = await this.locations.findById(locationId);
    const [ownStaffId, linkId, catalog] = await Promise.all([
      this.access.createStaffId(token, locationId),
      this.chat.linkId(token, location.brandId, now),
      this.catalogs.load(locationId),
    ]);
    return {
      token,
      now,
      linkId,
      location,
      today: TimeUtils.zonedDateStr(now, location.timezone),
      ownStaffId,
      catalog,
    };
  }
}
