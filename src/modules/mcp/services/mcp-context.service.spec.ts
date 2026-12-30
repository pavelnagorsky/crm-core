import {
  AiAccessLevel,
  AiConnectionKind,
  BusinessRole,
  UserRole,
} from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { AccessService } from '../../access/services/access.service.js';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { Read, Write } from '../../access/utils/permission.js';
import { authorizeTestToken } from '../../auth/testing/factories/token-payload.factory.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { ActiveConnection } from '../../oauth-server/interfaces/active-connection.interface.js';
import { OAuthConnectionsFacade } from '../../oauth-server/services/oauth-connections.facade.js';
import { McpContextService } from './mcp-context.service.js';

const owner = authorizeTestToken({
  sub: 'user-1',
  role: UserRole.ADMIN,
  brandMemberships: [{ brandId: 'brand-1', role: BusinessRole.OWNER }],
  locationMemberships: [
    {
      locationId: 'loc-1',
      brandId: 'brand-1',
      role: BusinessRole.OWNER,
      inherited: true,
    },
    {
      locationId: 'loc-2',
      brandId: 'brand-1',
      role: BusinessRole.OWNER,
      inherited: true,
    },
  ],
});
const connection: ActiveConnection = {
  id: 'connection-1',
  userId: 'user-1',
  userFirstName: 'Анна',
  userLastName: 'Ковалёва',
  kind: AiConnectionKind.BRAND,
  brandId: 'brand-1',
  level: AiAccessLevel.READ,
  clientName: 'ChatGPT',
  locationIds: ['loc-1'],
  createdAt: new Date(),
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
};

function setup(blocked = false) {
  const access = {
    userAccess: vi.fn(async () => ({
      role: owner.role,
      sessionsRevokedAt: null,
      signedOutAt: null,
      brandMemberships: owner.brandMemberships,
      locationMemberships: owner.locationMemberships,
      permissions: { ...owner.permissions, '*': ['*'] as ['*'] },
    })),
  };
  const billing = { isBrandBlocked: vi.fn(async () => blocked) };
  // `actingUser` is pure: the facade's other dependencies are not reached.
  const connections = new OAuthConnectionsFacade(
    ...(Array(7).fill(null) as ConstructorParameters<
      typeof OAuthConnectionsFacade
    >),
  );
  return new McpContextService(
    access as unknown as AccessService,
    billing as unknown as BillingFacade,
    connections,
  );
}

describe('McpContextService', () => {
  it('narrows a brand connection to its locations and level, without the platform role', async () => {
    const ctx = (await setup().build(connection))!;
    expect(ctx.tool).toMatchObject({
      audiences: ['salon'],
      brandId: 'brand-1',
      locationIds: ['loc-1'],
      clientName: 'ChatGPT',
    });
    expect(ctx.tool.user).toMatchObject({
      role: UserRole.USER,
      firstName: 'Анна',
      lastName: 'Ковалёва',
    });
    const user = ctx.tool.user;
    expect(
      hasRequiredPermissions(user, [Read(Claim.BOOKING)], {
        brandId: 'brand-1',
        locationId: 'loc-1',
      }),
    ).toBe(true);
    expect(
      hasRequiredPermissions(user, [Write(Claim.BOOKING)], {
        brandId: 'brand-1',
        locationId: 'loc-1',
      }),
    ).toBe(false);
    expect(
      hasRequiredPermissions(user, [Read(Claim.BOOKING)], {
        brandId: 'brand-1',
        locationId: 'loc-2',
      }),
    ).toBe(false);
    expect(ctx.blocked).toBe(false);
  });

  it('marks the context of a stopped brand', async () => {
    expect((await setup(true).build(connection))!.blocked).toBe(true);
  });

  it('gives a platform connection the live role and no locations', async () => {
    const ctx = (await setup().build({
      ...connection,
      kind: AiConnectionKind.PLATFORM,
      brandId: null,
      locationIds: [],
      level: AiAccessLevel.WRITE,
    }))!;
    expect(ctx.tool.user.role).toBe(UserRole.ADMIN);
    expect(ctx.tool.audiences).toEqual(['platform']);
    expect(ctx.tool.locationIds).toEqual([]);
    expect(ctx.blocked).toBe(false);
  });
});
