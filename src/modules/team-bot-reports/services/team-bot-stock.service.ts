import { Injectable } from '@nestjs/common';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { assertPermission } from '../../access/utils/assert-permission.js';
import { Read } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { InventorySearchOrderBy } from '../../inventory/enums/inventory-search-order-by.enum.js';
import { InventoryFacade } from '../../inventory/inventory.facade.js';
import { LocationService } from '../../location/services/location.service.js';
import { TelegramCabinetLinks } from '../../telegram/services/telegram-cabinet-links.service.js';
import { TelegramChatAccess } from '../../telegram/services/telegram-chat-access.service.js';
import { STOCK_SHOWN } from '../constants/team-bot-reports.constants.js';
import { StockReport } from '../interfaces/stock-report.interface.js';

/** «Что заканчивается»: products at their minimum or below. */
@Injectable()
export class TeamBotStock {
  constructor(
    private readonly locations: LocationService,
    private readonly inventory: InventoryFacade,
    private readonly pages: TelegramCabinetLinks,
    private readonly chat: TelegramChatAccess,
  ) {}

  async read(
    locationId: string,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<StockReport> {
    assertPermission(token, Read(Claim.INVENTORY), locationId);
    const { brandId } = await this.locations.findById(locationId);
    await this.chat.assertOpen(token, brandId, now);
    const { items, totalItems } = await this.inventory.searchInventory(
      locationId,
      {
        lowStock: true,
        page: 1,
        pageSize: STOCK_SHOWN,
        orderBy: InventorySearchOrderBy.DAYS_LEFT,
        orderDirection: OrderDirection.ASC,
      },
    );
    return {
      products: items,
      total: totalItems,
      url: this.pages.lowStock(locationId),
    };
  }
}
