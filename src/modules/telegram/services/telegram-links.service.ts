import { ForbiddenException, HttpStatus, Injectable } from '@nestjs/common';
import { TelegramLink } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { hasGlobalPermission } from '../../access/utils/has-global-permission.js';
import { AccessService } from '../../access/services/access.service.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LINK_USED_STEP_MS } from '../constants/link-used.constants.js';
import { RECENT_BRANDS } from '../constants/telegram.constants.js';
import { TelegramBotState } from '../interfaces/telegram-bot-state.interface.js';
import { TelegramContact } from '../interfaces/telegram-contact.interface.js';
import { isLinkLive } from '../rules/is-link-live.js';
import { contactColumns } from '../utils/contact-columns.js';

/** Nothing of the previous business is kept. */
const NEW_BRAND = {
  currentLocationId: null,
  awaitedText: null,
  askedText: null,
} as const;

/** Who is who: reads give only live links (`isLinkLive`), a dead one is the same as none. */
@Injectable()
export class TelegramLinksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: AccessService,
    private readonly brands: BrandService,
    private readonly locations: LocationService,
  ) {}

  async isLive(
    link: Pick<TelegramLink, 'userId' | 'connectedAt'>,
  ): Promise<boolean> {
    return isLinkLive(
      link.connectedAt,
      await this.access.userAccess(link.userId),
    );
  }

  async findByUser(userId: string): Promise<TelegramLink | null> {
    return this.live(
      await this.db.telegramLink.findUnique({ where: { userId } }),
    );
  }

  async findByTelegram(telegramUserId: bigint): Promise<TelegramLink | null> {
    return this.live(
      await this.db.telegramLink.findUnique({ where: { telegramUserId } }),
    );
  }

  async findByUsers(userIds: string[]): Promise<TelegramLink[]> {
    if (!userIds.length) return [];
    const links = await this.db.telegramLink.findMany({
      where: { userId: { in: [...new Set(userIds)] } },
    });
    const live = await Promise.all(links.map((link) => this.isLive(link)));
    return links.filter((_, index) => live[index]);
  }

  /** The chat, the username or the name changed in Telegram. */
  async updateContact(
    link: TelegramLink,
    contact: TelegramContact,
  ): Promise<TelegramLink> {
    const next = contactColumns(contact);
    if (
      link.chatId === next.chatId &&
      link.username === next.username &&
      link.name === next.name
    )
      return link;
    // Many: the link may be gone by now.
    await this.db.telegramLink.updateMany({
      where: { id: link.id },
      data: next,
    });
    return { ...link, ...next };
  }

  /** The person wrote to the bot or pressed a button; written at most once an hour. */
  async markUsed(link: TelegramLink, now = new Date()): Promise<void> {
    const stale = new Date(now.getTime() - LINK_USED_STEP_MS);
    if (link.lastUsedAt && link.lastUsedAt > stale) return;
    await this.db.telegramLink.updateMany({
      where: { id: link.id },
      data: { lastUsedAt: now },
    });
  }

  /** Works at once: the bot asks for the link on every update, the cards go with it. */
  async disconnect(userId: string): Promise<void> {
    await this.db.telegramLink.deleteMany({ where: { userId } });
  }

  /** The person blocked the bot. */
  async removeByTelegram(telegramUserId: bigint): Promise<void> {
    await this.db.telegramLink.deleteMany({ where: { telegramUserId } });
  }

  async remove(linkId: string): Promise<void> {
    await this.db.telegramLink.deleteMany({ where: { id: linkId } });
  }

  /** The business of the schedule, free time and answers. Another one starts anew: without a location and a screen. */
  async chooseBrand(user: TokenPayloadDto, brandId: string): Promise<void> {
    if (!(await this.mayOpen(user, brandId))) throw new ForbiddenException();
    const { id, currentBrandId, recentBrandIds } = await this.requireLink(user);
    await this.db.telegramLink.updateMany({
      where: { id },
      data: {
        currentBrandId: brandId,
        recentBrandIds: [
          brandId,
          ...recentBrandIds.filter((recent) => recent !== brandId),
        ].slice(0, RECENT_BRANDS),
        ...(currentBrandId !== brandId && NEW_BRAND),
      },
    });
  }

  /** What the bot remembers between messages. */
  async saveState(
    user: TokenPayloadDto,
    { locationId, screen, menuVersion }: TelegramBotState,
    now = new Date(),
  ): Promise<void> {
    const link = await this.requireLink(user);
    if (locationId && !(await this.mayChoose(user, link, locationId)))
      throw new ForbiddenException();
    await this.db.telegramLink.updateMany({
      where: { id: link.id },
      data: {
        ...(locationId && { currentLocationId: locationId }),
        ...(screen && { screenOpenedAt: now, ...screen }),
        ...(menuVersion !== undefined && { menuVersion }),
      },
    });
  }

  /** The chosen business was lost and one is left. True for the one caller that has to say so. */
  async replaceLostBrand(
    linkId: string,
    lostId: string,
    brandId: string,
  ): Promise<boolean> {
    const { count } = await this.db.telegramLink.updateMany({
      where: { id: linkId, currentBrandId: lostId },
      data: { currentBrandId: brandId, ...NEW_BRAND },
    });
    return count > 0;
  }

  private async requireLink(user: TokenPayloadDto): Promise<TelegramLink> {
    const link = await this.findByUser(user.sub);
    if (!link)
      throw new AppException(
        ErrorCode.TELEGRAM_NOT_CONNECTED,
        HttpStatus.NOT_FOUND,
      );
    return link;
  }

  /** A location of the current business the person works in; any one of it for an administrator of Klendo. */
  private async mayChoose(
    user: TokenPayloadDto,
    { currentBrandId }: TelegramLink,
    locationId: string,
  ): Promise<boolean> {
    if (
      !hasGlobalPermission(user.permissions) &&
      !user.locationMemberships.some((row) => row.locationId === locationId)
    )
      return false;
    const [location] = await this.locations.findActiveByIds([locationId]);
    return (
      !!location && (!currentBrandId || location.brandId === currentBrandId)
    );
  }

  /** An administrator of Klendo works in any business that is not deleted. */
  private async mayOpen(
    user: TokenPayloadDto,
    brandId: string,
  ): Promise<boolean> {
    if (hasGlobalPermission(user.permissions))
      return (await this.brands.findActiveIds([brandId])).has(brandId);
    return [...user.brandMemberships, ...user.locationMemberships].some(
      (membership) => membership.brandId === brandId,
    );
  }

  private async live(link: TelegramLink | null): Promise<TelegramLink | null> {
    return link && (await this.isLive(link)) ? link : null;
  }
}
