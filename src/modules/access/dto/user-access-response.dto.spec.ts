import { LocationFeature, UserRole } from '@prisma/client';
import {
  authorizeTestToken,
  tokenPayload,
} from '../../auth/testing/factories/token-payload.factory.js';
import { UserAccessResponseDto } from './user-access-response.dto.js';

describe('User access response', () => {
  it('exposes the global grant even when an administrator has no memberships', () => {
    const token = authorizeTestToken({
      ...tokenPayload(),
      role: UserRole.ADMIN,
      brandMemberships: [],
      locationMemberships: [],
    });
    expect(UserAccessResponseDto.fromToken(token, [], new Map())).toEqual({
      permissions: { '*': ['*'] },
      scopes: [],
    });
  });

  it('exposes the same scoped claims as the token and keeps membership context', () => {
    const token = tokenPayload();
    const response = UserAccessResponseDto.fromToken(token, [], new Map());
    expect(response.permissions).toEqual(token.permissions);
    expect(response.permissions).not.toHaveProperty('*');
    expect(response).not.toHaveProperty('platformAdmin');
    expect(response.scopes).toContainEqual(
      expect.objectContaining({
        brandId: 'brand-1',
        locationId: 'location-1',
        permissions: token.permissions?.['L:location-1'],
      }),
    );
  });

  it('gives a location scope its features and a brand scope the union of its locations', () => {
    const token = tokenPayload();
    const location = token.locationMemberships[0];
    const response = UserAccessResponseDto.fromToken(
      {
        ...token,
        locationMemberships: [
          location,
          { ...location, locationId: 'location-2' },
        ],
      },
      [],
      new Map([
        [location.locationId, [LocationFeature.PEOPLE]],
        ['location-2', [LocationFeature.PEOPLE, LocationFeature.GROUPS]],
      ]),
    );
    expect(response.scopes).toContainEqual(
      expect.objectContaining({
        locationId: location.locationId,
        features: [LocationFeature.PEOPLE],
      }),
    );
    expect(response.scopes).toContainEqual(
      expect.objectContaining({
        brandId: location.brandId,
        locationId: null,
        features: [LocationFeature.PEOPLE, LocationFeature.GROUPS],
      }),
    );
  });
});
