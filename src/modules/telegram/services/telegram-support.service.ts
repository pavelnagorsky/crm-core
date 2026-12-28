import { Injectable } from '@nestjs/common';
import { BusinessRole } from '@prisma/client';
import { AccessService } from '../../access/services/access.service.js';
import { UserAccess } from '../../access/interfaces/user-access.interface.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { UserService } from '../../user/services/user.service.js';
import { TelegramSupportPerson } from '../interfaces/telegram-support-person.interface.js';
import { TelegramCabinetLinks } from './telegram-cabinet-links.service.js';
import { TelegramLinksService } from './telegram-links.service.js';

const RANK = [BusinessRole.OWNER, BusinessRole.MANAGER, BusinessRole.STAFF];

/** Tells the support bot who writes: the id of a person in Telegram is the same for all bots. */
@Injectable()
export class TelegramSupportService {
  constructor(
    private readonly links: TelegramLinksService,
    private readonly access: AccessService,
    private readonly users: UserService,
    private readonly brands: BrandService,
    private readonly billing: BillingFacade,
    private readonly pages: TelegramCabinetLinks,
  ) {}

  /** Null: this Telegram is not connected to Klendo. */
  async findPerson(
    telegramUserId: bigint,
    now = new Date(),
  ): Promise<TelegramSupportPerson | null> {
    const link = await this.links.findByTelegram(telegramUserId);
    if (!link) return null;
    const access = await this.access.userAccess(link.userId);
    if (!access) return null;
    const roles = rolesByBrand(access);
    const ids = [...roles.keys()];
    const [user, names] = await Promise.all([
      this.users.findById(link.userId),
      this.brands.findNames(ids),
    ]);
    const brands = await Promise.all(
      ids.map(async (id) => ({
        name: names.get(id) ?? '',
        role: roles.get(id)!,
        adminUrl: this.pages.adminSubscription(id),
        ...(await this.billing.planSummary(id, now)),
      })),
    );
    return {
      name: [user.firstName, user.lastName].filter(Boolean).join(' '),
      email: user.email,
      brands: brands.sort(
        (a, b) =>
          RANK.indexOf(a.role) - RANK.indexOf(b.role) ||
          a.name.localeCompare(b.name, 'ru'),
      ),
    };
  }
}

function rolesByBrand(access: UserAccess): Map<string, BusinessRole> {
  const roles = new Map<string, BusinessRole>();
  for (const { brandId, role } of [
    ...access.brandMemberships,
    ...access.locationMemberships,
  ]) {
    const known = roles.get(brandId);
    if (!known || RANK.indexOf(role) < RANK.indexOf(known))
      roles.set(brandId, role);
  }
  return roles;
}
