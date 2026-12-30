import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { BusinessRole, UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { AccessService } from '../../access/services/access.service.js';
import { UserAccess } from '../../access/interfaces/user-access.interface.js';
import { TokenPayloadDto } from '../dto/token-payload.dto.js';
import { SessionGuard } from './session.guard.js';

const access: UserAccess = {
  role: UserRole.USER,
  sessionsRevokedAt: null,
  signedOutAt: null,
  brandMemberships: [{ brandId: 'brand-1', role: BusinessRole.OWNER }],
  locationMemberships: [
    {
      locationId: 'location-1',
      brandId: 'brand-1',
      role: BusinessRole.OWNER,
      inherited: true,
    },
  ],
  permissions: { 'B:brand-1': { brand: 'read' } } as UserAccess['permissions'],
};

function setup(value: UserAccess | null, token: Partial<TokenPayloadDto>) {
  const service = {
    userAccess: vi.fn().mockResolvedValue(value),
  } as unknown as AccessService;
  const request: { user?: TokenPayloadDto } = {
    user: {
      sub: 'user-1',
      role: UserRole.USER,
      firstName: 'Анна',
      brandMemberships: [],
      locationMemberships: [],
      ...token,
    } as TokenPayloadDto,
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { guard: new SessionGuard(service), service, request, context };
}

describe('SessionGuard', () => {
  it('fills the request with the cached access, keeping the token identity', async () => {
    const { guard, request, context, service } = setup(access, {
      iat: 1_800_000_000,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(service.userAccess).toHaveBeenCalledWith('user-1');
    expect(request.user).toMatchObject({
      sub: 'user-1',
      firstName: 'Анна',
      role: UserRole.USER,
      brandMemberships: access.brandMemberships,
      locationMemberships: access.locationMemberships,
      permissions: access.permissions,
    });
  });

  it('takes the platform role from the cache, not from the token', async () => {
    const { guard, request, context } = setup(
      { ...access, role: UserRole.USER },
      { role: UserRole.ADMIN },
    );

    await guard.canActivate(context);

    expect(request.user?.role).toBe(UserRole.USER);
  });

  it('rejects a token of a user that no longer exists', async () => {
    const { guard, context } = setup(null, { iat: 1_800_000_000 });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects a token issued before the sessions were revoked', async () => {
    const { guard, context } = setup(
      { ...access, sessionsRevokedAt: 1_800_000_010_000 },
      { iat: 1_800_000_009 },
    );

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('accepts a token issued in the second of the revocation or later', async () => {
    const revokedAt = 1_800_000_010_000;
    for (const iat of [1_800_000_010, 1_800_000_011]) {
      const { guard, context } = setup(
        { ...access, sessionsRevokedAt: revokedAt },
        { iat },
      );
      await expect(guard.canActivate(context)).resolves.toBe(true);
    }
  });

  it('rejects a token issued before the sign-out on other devices', async () => {
    const value = {
      ...access,
      sessionsRevokedAt: 1_700_000_000_000,
      signedOutAt: 1_800_000_010_000,
    };
    const old = setup(value, { iat: 1_800_000_009 });
    await expect(old.guard.canActivate(old.context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    const fresh = setup(value, { iat: 1_800_000_010 });
    await expect(fresh.guard.canActivate(fresh.context)).resolves.toBe(true);
  });

  it('rejects a request without a verified token', async () => {
    const { guard, context, request, service } = setup(access, {});
    delete request.user;

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(service.userAccess).not.toHaveBeenCalled();
  });
});
