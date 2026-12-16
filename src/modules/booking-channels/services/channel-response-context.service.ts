import { Injectable } from '@nestjs/common';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Read } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BookingChannelStats } from '../interfaces/booking-channel-stats.interface.js';
import { ChannelResponseContext } from '../interfaces/channel-response-context.interface.js';
import { ChannelWithLocations } from '../interfaces/channel-with-locations.interface.js';
import { channelLocationIds } from '../rules/channel-locations.js';
import { BookingChannelStatsService } from './booking-channel-stats.service.js';
import { BookingPageLinksService } from './booking-page-links.service.js';

/** What cabinet responses of channels need: totals, own page paths of the locations, readable locations. */
@Injectable()
export class ChannelResponseContextService {
  constructor(
    private readonly stats: BookingChannelStatsService,
    private readonly links: BookingPageLinksService,
  ) {}

  async forPages(
    pages: readonly (ChannelWithLocations & { id: string })[],
    token: TokenPayloadDto,
  ): Promise<Map<string, ChannelResponseContext>> {
    const stats = await this.stats.forPages(pages.map((page) => page.id));
    return this.build(pages, stats, token);
  }

  async forWidgets(
    widgets: readonly (ChannelWithLocations & { id: string })[],
    token: TokenPayloadDto,
  ): Promise<Map<string, ChannelResponseContext>> {
    const stats = await this.stats.forWidgets(widgets.map((widget) => widget.id));
    return this.build(widgets, stats, token);
  }

  private async build(
    channels: readonly (ChannelWithLocations & { id: string })[],
    stats: ReadonlyMap<string, BookingChannelStats>,
    token: TokenPayloadDto,
  ): Promise<Map<string, ChannelResponseContext>> {
    const locationIds = [...new Set(channels.flatMap(channelLocationIds))];
    const own = await this.links.ownPagePaths(locationIds);
    const pagePaths = new Map([...own].map(([id, link]) => [id, link.path]));
    const statLocationIds = [...stats.values()].flatMap((item) =>
      item.byLocation.map((row) => row.locationId),
    );
    const readable = new Set(
      [...new Set([...locationIds, ...statLocationIds])].filter((id) =>
        hasPermission(token, Read(Claim.BOOKING_CHANNEL), id, true),
      ),
    );
    return new Map(
      channels.map((channel) => [
        channel.id,
        { stats: stats.get(channel.id), pagePaths, readable },
      ]),
    );
  }
}
