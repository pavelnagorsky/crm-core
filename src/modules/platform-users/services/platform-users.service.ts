import {
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { UserSignIn } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AccessDirectoryService } from '../../access/directory/services/access-directory.service.js';
import { AccountAdminService } from '../../auth/services/account-admin.service.js';
import { UserSignInsService } from '../../auth/services/user-sign-ins.service.js';
import { BrandDirectoryService } from '../../brand/directory/services/brand-directory.service.js';
import { LocationDirectoryService } from '../../location/directory/services/location-directory.service.js';
import { AiConnectionUsageService } from '../../oauth-server/directory/services/ai-connection-usage.service.js';
import { TelegramUsageService } from '../../telegram/directory/services/telegram-usage.service.js';
import { PlatformUserOrderBy } from '../enums/platform-user-order-by.enum.js';
import { PlatformUserCard } from '../interfaces/platform-user-card.interface.js';
import { PlatformUserFilter } from '../interfaces/platform-user-filter.interface.js';
import { PlatformUserListItem } from '../interfaces/platform-user-list-item.interface.js';
import { PlatformUserRow } from '../interfaces/platform-user-row.interface.js';
import { PlatformUserSummary } from '../interfaces/platform-user-summary.interface.js';
import { PlatformUserQueries } from '../queries/platform-user.queries.js';
import { userBusinesses } from '../rules/user-businesses.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';

/** People of the platform for its administrator: the list, the card and the account actions. */
@Injectable()
export class PlatformUsersService {
  private readonly logger = new Logger(PlatformUsersService.name);

  constructor(
    private readonly queries: PlatformUserQueries,
    private readonly access: AccessDirectoryService,
    private readonly brands: BrandDirectoryService,
    private readonly locations: LocationDirectoryService,
    private readonly telegram: TelegramUsageService,
    private readonly ai: AiConnectionUsageService,
    private readonly signInHistory: UserSignInsService,
    private readonly accounts: AccountAdminService,
  ) {}

  async search(
    filter: PlatformUserFilter,
    page: number,
    pageSize: number,
    orderBy?: PlatformUserOrderBy,
    orderDirection?: OrderDirection,
  ): Promise<{ items: PlatformUserListItem[]; totalItems: number }> {
    const { rows, totalItems } = await this.queries.page(
      filter,
      page,
      pageSize,
      orderBy,
      orderDirection,
    );
    const items = await this.withBusinesses(rows);
    // The list names only the businesses that count for the tabs.
    return {
      items: items.map((item) => ({
        ...item,
        businesses: item.businesses.filter((business) => !business.deletedAt),
      })),
      totalItems,
    };
  }

  summary(filter: PlatformUserFilter): Promise<PlatformUserSummary> {
    return this.queries.summary(filter);
  }

  async card(id: string): Promise<PlatformUserCard> {
    const row = await this.find(id);
    const [[item], telegram, ai] = await Promise.all([
      this.withBusinesses([row]),
      this.telegram.lastUse([id]),
      this.ai.lastUse([id]),
    ]);
    return {
      ...item,
      telegram: {
        connected: telegram.has(id),
        lastUsedAt: telegram.get(id) ?? null,
      },
      ai: { connected: ai.has(id), lastUsedAt: ai.get(id) ?? null },
    };
  }

  async signIns(
    id: string,
    page: number,
    pageSize: number,
  ): Promise<{ items: UserSignIn[]; totalItems: number }> {
    await this.find(id);
    return this.signInHistory.history(id, page, pageSize);
  }

  async resendConfirmation(actorId: string, id: string): Promise<void> {
    await this.accounts.resendConfirmation(id);
    this.logAction(actorId, id, 'resend-confirmation');
  }

  async sendPasswordHelp(actorId: string, id: string): Promise<void> {
    await this.accounts.sendPasswordHelp(id);
    this.logAction(actorId, id, 'send-password-help');
  }

  async endSessions(actorId: string, id: string): Promise<void> {
    if (actorId === id)
      throw new AppException(
        ErrorCode.CANNOT_END_OWN_SESSIONS,
        HttpStatus.CONFLICT,
      );
    await this.accounts.endSessions(id);
    this.logAction(actorId, id, 'end-sessions');
  }

  private logAction(actorId: string, subjectId: string, action: string) {
    this.logger.log(
      `platform action: actor=${actorId} subject=${subjectId} action=${action}`,
    );
  }

  private async find(id: string): Promise<PlatformUserRow> {
    const row = await this.queries.find(id);
    if (!row) throw new NotFoundException('User not found');
    return row;
  }

  private async withBusinesses(
    rows: PlatformUserRow[],
  ): Promise<PlatformUserListItem[]> {
    const roles = await this.access.rolesOf(rows.map((row) => row.id));
    const brandIds = [...new Set(roles.map((role) => role.brandId))];
    const [brands, locations] = await Promise.all([
      this.brands.findMany(brandIds),
      this.locations.byBrands(brandIds),
    ]);
    const brandById = new Map(brands.map((brand) => [brand.id, brand]));
    const locationNames = new Map(
      locations.map((location) => [location.id, location.name]),
    );
    return rows.map((row) => ({
      ...row,
      businesses: userBusinesses(
        roles.filter((role) => role.userId === row.id),
        brandById,
        locationNames,
      ),
    }));
  }
}
