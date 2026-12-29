import { BusinessRole } from '@prisma/client';
import { PermissionAccess } from '../../../access/enums/permission-access.enum.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { tokenPayload } from '../../../auth/testing/factories/token-payload.factory.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { clientPhoneReach } from './client-phone-reach.rules.js';

const BRAND = 'brand-1';
const LOCATION = 'location-1';
const own = [
  { id: 'staff-1', locationId: LOCATION },
  { id: 'elsewhere', locationId: 'location-of-another-brand' },
];

const withGrants = (
  permissions: TokenPayloadDto['permissions'],
): TokenPayloadDto => ({
  ...tokenPayload(BusinessRole.STAFF, LOCATION, BRAND),
  permissions,
});

describe('clientPhoneReach', () => {
  it('shows every number to who reads the client base', () => {
    const owner = tokenPayload(BusinessRole.OWNER, LOCATION, BRAND);
    expect(clientPhoneReach(owner, BRAND, own).all).toBe(true);
  });

  it('shows a master only the clients booked with them in this business', () => {
    const master = tokenPayload(BusinessRole.STAFF, LOCATION, BRAND);
    expect(clientPhoneReach(master, BRAND, own)).toEqual({
      all: false,
      locationIds: [],
      staffIds: ['staff-1'],
    });
  });

  it('shows the clients of the location to who runs all its bookings', () => {
    const reach = clientPhoneReach(
      withGrants({
        [`L:${LOCATION}`]: { [Claim.BOOKING]: PermissionAccess.READ_WRITE },
      }),
      BRAND,
      [],
    );
    expect(reach).toEqual({
      all: false,
      locationIds: [LOCATION],
      staffIds: [],
    });
  });

  it('shows nothing to an administrator of Klendo without a role in the business', () => {
    const admin: TokenPayloadDto = {
      ...withGrants({ '*': ['*'] }),
      locationMemberships: [],
    };
    expect(clientPhoneReach(admin, BRAND, [])).toEqual({
      all: false,
      locationIds: [],
      staffIds: [],
    });
  });
});
