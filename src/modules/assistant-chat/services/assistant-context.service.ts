import { ForbiddenException, Injectable } from '@nestjs/common';
import { AiAccessLevel, UserRole } from '@prisma/client';
import { AccessService } from '../../access/services/access.service.js';
import { hasGlobalPermission } from '../../access/utils/has-global-permission.js';
import { ToolAudience } from '../../assistant-tools/enums/tool-audience.enum.js';
import { ToolContext } from '../../assistant-tools/interfaces/tool-context.interface.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { brandClosed } from '../../telegram/utils/brand-closed.js';
import { UserService } from '../../user/services/user.service.js';

/** How the daily totals of tool calls name the dialogue. */
const CLIENT_NAME = 'Klendo Telegram';

/** Who acts in the dialogue: the person with their live rights, in one business. */
@Injectable()
export class AssistantContextService {
  constructor(
    private readonly access: AccessService,
    private readonly users: UserService,
    private readonly brands: BrandService,
    private readonly locations: LocationService,
    private readonly billing: BillingFacade,
  ) {}

  /** The person works in the business and it is open; an administrator of Klendo asks about any. */
  async assertOpenBrand(
    user: TokenPayloadDto,
    brandId: string,
    now: Date,
  ): Promise<void> {
    const admin = hasGlobalPermission(user.permissions);
    const has = admin
      ? (await this.brands.findActiveIds([brandId])).has(brandId)
      : [...user.brandMemberships, ...user.locationMemberships].some(
          (row) => row.brandId === brandId,
        );
    if (!has) throw new ForbiddenException();
    if (!admin && (await this.billing.isBrandBlocked(brandId, now)))
      throw brandClosed(brandId);
  }

  /** Throws when the person has lost the business or it is closed: also a press under an old message changes nothing. */
  async build(
    userId: string,
    brandId: string,
    now: Date,
  ): Promise<{ ctx: ToolContext; personName: string }> {
    const [access, person] = await Promise.all([
      this.access.userAccess(userId),
      this.users.findById(userId),
    ]);
    if (!access) throw new ForbiddenException();
    const user: TokenPayloadDto = {
      sub: userId,
      role: access.role,
      firstName: person.firstName ?? undefined,
      lastName: person.lastName ?? undefined,
      brandMemberships: access.brandMemberships,
      locationMemberships: access.locationMemberships,
      permissions: access.permissions,
    };
    await this.assertOpenBrand(user, brandId, now);
    const admin = hasGlobalPermission(user.permissions);
    const locations = await this.locations.listByBrand(brandId);
    const own = new Set(
      access.locationMemberships.map((row) => row.locationId),
    );
    return {
      personName:
        [person.firstName, person.lastName].filter(Boolean).join(' ') ||
        'сотрудник',
      ctx: {
        user,
        callerId: `chat:${userId}`,
        connectionId: null,
        audiences:
          access.role === UserRole.ADMIN
            ? [ToolAudience.SALON, ToolAudience.PLATFORM]
            : [ToolAudience.SALON],
        // An action of the dialogue is only offered: the button does it.
        level: AiAccessLevel.WRITE,
        clientName: CLIENT_NAME,
        brandId,
        locationIds: locations
          .map((location) => location.id)
          .filter((id) => admin || own.has(id)),
        now,
      },
    };
  }
}
