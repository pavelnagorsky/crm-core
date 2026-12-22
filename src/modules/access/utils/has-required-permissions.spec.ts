import { Claim } from '../enums/claim.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { tokenPayload } from '../../auth/testing/factories/token-payload.factory.js';
import { Read, Write } from './permission.js';
import { hasRequiredPermissions } from './has-required-permissions.js';

describe('hasRequiredPermissions', () => {
  const staff = tokenPayload('STAFF');
  const owner = tokenPayload('OWNER');
  const global = {
    ...tokenPayload('STAFF'),
    permissions: { '*': ['*'] },
  } as TokenPayloadDto;

  it('accepts one alternative of a group', () => {
    expect(
      hasRequiredPermissions(
        staff,
        [[Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)]],
        { locationId: 'location-1' },
      ),
    ).toBe(true);
  });

  it('requires every item outside a group', () => {
    expect(
      hasRequiredPermissions(
        staff,
        [[Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)], Write(Claim.ORDER)],
        { locationId: 'location-1' },
      ),
    ).toBe(false);
  });

  it.each([
    { requirements: [] },
    { requirements: [[]] },
    { requirements: [['unknown']] },
  ])('fails closed for requirements $requirements', ({ requirements }) => {
    expect(
      hasRequiredPermissions(global, requirements as never, {
        brandId: 'brand-1',
        locationId: 'location-1',
      }),
    ).toBe(false);
  });

  it('fails without a token or a scope id', () => {
    expect(
      hasRequiredPermissions(undefined, [Read(Claim.BOOKING)], {
        locationId: 'location-1',
      }),
    ).toBe(false);
    expect(hasRequiredPermissions(global, [Read(Claim.BOOKING)], {})).toBe(
      false,
    );
  });

  it('checks a location permission only in that location', () => {
    expect(
      hasRequiredPermissions(owner, [Read(Claim.BOOKING)], {
        brandId: 'brand-1',
        locationId: 'other',
      }),
    ).toBe(false);
  });

  it('checks a brand permission in the brand', () => {
    expect(
      hasRequiredPermissions(owner, [Read(Claim.CLIENT)], {
        brandId: 'brand-1',
      }),
    ).toBe(true);
    expect(
      hasRequiredPermissions(owner, [Read(Claim.CLIENT)], {
        brandId: 'brand-2',
      }),
    ).toBe(false);
  });

  it('accepts global claims anywhere with a scope id', () => {
    expect(
      hasRequiredPermissions(global, [Write(Claim.ORDER)], {
        locationId: 'unrelated',
      }),
    ).toBe(true);
  });
});
