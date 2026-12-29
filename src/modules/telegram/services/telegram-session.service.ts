import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AiFeature,
  BusinessRole,
  TelegramAwaitedText,
  TelegramLink,
} from '@prisma/client';
import { subMinutes } from 'date-fns';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionScope } from '../../access/enums/permission-scope.enum.js';
import { PermissionRequirement } from '../../access/interfaces/permission-requirement.interface.js';
import { UserAccess } from '../../access/interfaces/user-access.interface.js';
import { AccessService } from '../../access/services/access.service.js';
import { hasGlobalPermission } from '../../access/utils/has-global-permission.js';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { mayInvite } from '../../access/utils/may-invite.js';
import { Read, Write } from '../../access/utils/permission.js';
import { seesOwnPay } from '../../access/utils/sees-own-pay.js';
import { AiAllowanceService } from '../../ai-allowance/services/ai-allowance.service.js';
import { AuthService } from '../../auth/services/auth.service.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { UserService } from '../../user/services/user.service.js';
import {
  BOT_SESSION_SECONDS,
  SCREEN_STATE_MINUTES,
} from '../constants/telegram.constants.js';
import { TelegramContact } from '../interfaces/telegram-contact.interface.js';
import { TelegramSessionLocation } from '../interfaces/telegram-session-location.interface.js';
import { TelegramSession } from '../interfaces/telegram-session.interface.js';
import { TelegramCabinetLinks } from './telegram-cabinet-links.service.js';
import { TelegramLinksService } from './telegram-links.service.js';

/** Sign-in of the bot: it keeps nothing, so every update starts with the person's live access. */
@Injectable()
export class TelegramSessionService {
  constructor(
    private readonly links: TelegramLinksService,
    private readonly access: AccessService,
    private readonly auth: AuthService,
    private readonly users: UserService,
    private readonly brands: BrandService,
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly billing: BillingFacade,
    private readonly pages: TelegramCabinetLinks,
    private readonly allowance: AiAllowanceService,
  ) {}

  async open(
    contact: TelegramContact,
    now = new Date(),
  ): Promise<TelegramSession> {
    const link = await this.links.findByTelegram(contact.telegramUserId);
    if (!link) notConnected();
    await this.links.markUsed(link, now);
    return this.build(await this.links.updateContact(link, contact), now);
  }

  async build(link: TelegramLink, now = new Date()): Promise<TelegramSession> {
    const access = await this.access.userAccess(link.userId);
    if (!access) notConnected();
    const admin = hasGlobalPermission(access.permissions);
    const brands = await this.brandsOf(link, access, admin, now);
    const { currentBrandId, lostBrand } = await this.currentBrand(
      link,
      brands.map((brand) => brand.id),
    );
    const current = brands.find((brand) => brand.id === currentBrandId);
    const [accessToken, user, locations, assistant, recentBrands] =
      await Promise.all([
        this.auth.issueShortAccessToken(link.userId, BOT_SESSION_SECONDS),
        this.users.findById(link.userId),
        current && !current.closed
          ? this.locationsOf(link.userId, access, admin, current.id, now)
          : [],
        currentBrandId
          ? this.allowance.view(
              access,
              { brandId: currentBrandId, feature: AiFeature.TEAM_ASSISTANT },
              now,
            )
          : { on: false, allowance: null },
        admin ? this.recentBrandsOf(link) : [],
      ]);
    const isScreenFresh =
      !!link.screenOpenedAt &&
      link.screenOpenedAt >= subMinutes(now, SCREEN_STATE_MINUTES);
    // The screen of a business the person has just lost; a search of a business goes on.
    const isScreenHere = link.currentBrandId === currentBrandId;
    const awaitsHere =
      isScreenHere || link.awaitedText === TelegramAwaitedText.BRAND;
    const name =
      tidy(`${user.firstName ?? ''} ${user.lastName ?? ''}`) || tidy(link.name);
    // Also of a closed business: «Мои уведомления» is where the bot is disconnected.
    const page =
      access.locationMemberships.find(
        (row) => row.brandId === currentBrandId,
      ) ?? access.locationMemberships[0];
    return {
      accessToken,
      person: { firstName: tidy(user.firstName ?? '') || name, name },
      admin,
      brands,
      lostBrand,
      currentBrandId,
      locations,
      currentLocationId:
        locations.find(({ id }) => id === link.currentLocationId)?.id ?? null,
      recentBrands,
      awaitedText: isScreenFresh && awaitsHere ? link.awaitedText : null,
      askedText: isScreenFresh && isScreenHere ? link.askedText : null,
      menuVersion: link.menuVersion,
      assistant,
      links: {
        cabinet: this.pages.cabinet(),
        notifications: this.pages.notifications(page?.locationId),
        support: this.pages.support(),
      },
    };
  }

  /**
   * The person's own businesses. An administrator of Klendo opens any other one by its name: the chosen one is among
   * them, and nothing is closed for them, like in the cabinet.
   */
  private async brandsOf(
    link: TelegramLink,
    access: UserAccess,
    admin: boolean,
    now: Date,
  ): Promise<TelegramSession['brands']> {
    const opened =
      admin && link.currentBrandId
        ? await this.brands.findActiveIds([link.currentBrandId])
        : [];
    const ids = [
      ...new Set([
        ...[...access.brandMemberships, ...access.locationMemberships].map(
          (row) => row.brandId,
        ),
        ...opened,
      ]),
    ];
    const names = await this.brands.findNames(ids);
    const brands = await Promise.all(
      ids.map(async (id) => ({
        id,
        name: names.get(id) ?? '',
        owner: access.brandMemberships.some(
          (row) => row.brandId === id && row.role === BusinessRole.OWNER,
        ),
        closed: admin ? null : await this.billing.closedReason(id, now),
        billingUrl: this.pages.billing(id),
      })),
    );
    return brands.sort(
      (a, b) => a.name.localeCompare(b.name, 'ru') || (a.id < b.id ? -1 : 1),
    );
  }

  /** Businesses an administrator of Klendo opened lately, those that still work. */
  private async recentBrandsOf({
    recentBrandIds,
  }: TelegramLink): Promise<TelegramSession['recentBrands']> {
    const [active, names] = await Promise.all([
      this.brands.findActiveIds(recentBrandIds),
      this.brands.findNames(recentBrandIds),
    ]);
    return recentBrandIds
      .filter((id) => active.has(id))
      .map((id) => ({ id, name: names.get(id) ?? '' }));
  }

  /**
   * The chosen business while the person has it; the only one is chosen by itself. A lost one stays in the link, so its
   * name is given until the person chooses again.
   */
  private async currentBrand(
    link: TelegramLink,
    brandIds: string[],
  ): Promise<Pick<TelegramSession, 'currentBrandId' | 'lostBrand'>> {
    const chosen = link.currentBrandId;
    if (chosen && brandIds.includes(chosen))
      return { currentBrandId: chosen, lostBrand: null };
    const only = brandIds.length === 1 ? brandIds[0] : null;
    const tell =
      chosen !== null &&
      (!only || (await this.links.replaceLostBrand(link.id, chosen, only)));
    return {
      currentBrandId: only,
      lostBrand: tell ? await this.brands.findName(chosen) : null,
    };
  }

  private async locationsOf(
    userId: string,
    access: UserAccess,
    admin: boolean,
    brandId: string,
    now: Date,
  ): Promise<TelegramSessionLocation[]> {
    const ids = access.locationMemberships
      .filter((row) => row.brandId === brandId)
      .map((row) => row.locationId)
      .filter((id) => {
        const grants = access.permissions[`${PermissionScope.LOCATION}:${id}`];
        return !!grants && Object.keys(grants).length > 0;
      });
    const [locations, profiles] = await Promise.all([
      admin
        ? this.locations.listByBrand(brandId)
        : this.locations.findActiveByIds(ids),
      this.staff.accessProfilesForUser(userId),
    ]);
    const staffIds = new Map(profiles.map((row) => [row.locationId, row.id]));
    const token = { sub: userId, ...access };
    return locations
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((location) => {
        const place = { brandId, locationId: location.id };
        const may = (requirement: PermissionRequirement) =>
          hasRequiredPermissions(token, [requirement], place);
        const staffId = staffIds.get(location.id) ?? null;
        return {
          id: location.id,
          name: location.name,
          timezone: location.timezone,
          today: TimeUtils.zonedDateStr(now, location.timezone),
          can: {
            bookings: may(Read(Claim.BOOKING))
              ? 'ALL'
              : may(Read(Claim.BOOKING_OWN))
                ? 'OWN'
                : null,
            closeOwnTime:
              staffId !== null &&
              (may(Write(Claim.CALENDAR_BLOCKS)) ||
                may(Write(Claim.CALENDAR_BLOCKS_OWN))),
            closeAnyTime: may(Write(Claim.CALENDAR_BLOCKS)),
            revenue: may(Read(Claim.ANALYTICS_LOCATION)),
            clients: may(Read(Claim.CLIENT)),
            book: may(Write(Claim.BOOKING)) || may(Write(Claim.BOOKING_OWN)),
            bookAnyone: may(Write(Claim.BOOKING)),
            invite: mayInvite(token, place),
            earnings: staffId !== null && seesOwnPay(token, place),
            stock: may(Read(Claim.INVENTORY)),
          },
          calendarUrl: this.pages.calendar(location.id),
          staffId,
        };
      });
  }
}

/** Names are typed by people: «Иван » and «Иван  Иванов» are said without the stray spaces. */
function tidy(name: string): string {
  return name.trim().replace(regularExpressions.whitespaceRun, ' ');
}

function notConnected(): never {
  throw new AppException(
    ErrorCode.TELEGRAM_NOT_CONNECTED,
    HttpStatus.NOT_FOUND,
  );
}
