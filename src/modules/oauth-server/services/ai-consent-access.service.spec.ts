import { AiAction } from '../../assistant-tools/enums/ai-action.enum.js';
import { BusinessRole, UserRole } from '@prisma/client';
import { authorizeTestToken } from '../../auth/testing/factories/token-payload.factory.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { AiConsentAccessService } from './ai-consent-access.service.js';

const member = (locationId: string, brandId: string, role: BusinessRole) => ({
  locationId,
  brandId,
  role,
});

/** Owner of brand-1 (loc-1, loc-2), manager of brand-2, staff of brand-3, owner of the deleted brand-4. */
const person = authorizeTestToken({
  sub: 'user-1',
  role: UserRole.USER,
  brandMemberships: [{ brandId: 'brand-1', role: BusinessRole.OWNER }],
  locationMemberships: [
    member('loc-1', 'brand-1', BusinessRole.OWNER),
    member('loc-2', 'brand-1', BusinessRole.OWNER),
    member('loc-3', 'brand-2', BusinessRole.MANAGER),
    member('loc-4', 'brand-3', BusinessRole.STAFF),
    member('loc-5', 'brand-4', BusinessRole.OWNER),
  ],
});

function setup() {
  const locations = {
    // loc-2 is deleted.
    findActiveByIds: vi.fn(async (ids: readonly string[]) =>
      [
        { id: 'loc-1', brandId: 'brand-1', name: 'Центр' },
        { id: 'loc-3', brandId: 'brand-2', name: 'Восток' },
        { id: 'loc-4', brandId: 'brand-3', name: 'Запад' },
        { id: 'loc-5', brandId: 'brand-4', name: 'Юг' },
      ].filter((location) => ids.includes(location.id)),
    ),
    countActiveByBrands: vi.fn(
      async () =>
        new Map([
          ['brand-1', 3],
          ['brand-2', 1],
        ]),
    ),
  };
  const brands = {
    findActiveIds: vi.fn(
      async (ids: string[]) => new Set(ids.filter((id) => id !== 'brand-4')),
    ),
    findNames: vi.fn(
      async () =>
        new Map([
          ['brand-1', 'Локон'],
          ['brand-2', 'Альфа'],
          ['brand-4', 'Старый'],
        ]),
    ),
  };
  return new AiConsentAccessService(
    locations as unknown as LocationService,
    brands as unknown as BrandService,
  );
}

describe('AiConsentAccessService', () => {
  it('offers «Вся платформа» only to a platform admin', () => {
    const access = setup();
    expect(access.canConnectPlatform(person)).toBe(false);
    expect(access.canConnectPlatform({ ...person, role: UserRole.ADMIN })).toBe(
      true,
    );
  });

  it('lets an owner or a manager connect their own locations only', () => {
    const access = setup();
    expect(access.canConnect(person, 'brand-1', ['loc-1', 'loc-2'])).toBe(true);
    expect(access.canConnect(person, 'brand-2', ['loc-3'])).toBe(true);
    expect(access.canConnect(person, 'brand-1', ['loc-1', 'loc-9'])).toBe(
      false,
    );
    expect(access.canConnect(person, 'brand-3', ['loc-4'])).toBe(false);
  });

  it('never lets the platform-wide claim of an admin connect a brand the admin is not in', () => {
    const admin = authorizeTestToken({
      sub: 'admin-1',
      role: UserRole.ADMIN,
      brandMemberships: [],
      locationMemberships: [],
    });
    expect(setup().canConnect(admin, 'brand-1', ['loc-1'])).toBe(false);
  });

  it('shows every connection of the brand to the owner, own ones to a manager', () => {
    const access = setup();
    expect(access.canManageAll(person, 'brand-1')).toBe(true);
    expect(access.canManageAll(person, 'brand-2')).toBe(false);
  });

  it('knows the members of a brand', () => {
    const access = setup();
    expect(access.isMember(person, 'brand-3')).toBe(true);
    expect(access.isMember(person, 'brand-9')).toBe(false);
    expect(
      access.isMember({ ...person, role: UserRole.ADMIN }, 'brand-9'),
    ).toBe(true);
  });

  it('offers active brands with the active locations the person may connect, by name', async () => {
    const options = await setup().brandOptions(person);
    expect(
      options.map((brand) => ({
        id: brand.id,
        name: brand.name,
        locations: brand.locations.map((location) => location.id),
        hasOtherLocations: brand.hasOtherLocations,
      })),
    ).toEqual([
      {
        id: 'brand-2',
        name: 'Альфа',
        locations: ['loc-3'],
        hasOtherLocations: false,
      },
      {
        id: 'brand-1',
        name: 'Локон',
        locations: ['loc-1'],
        hasOtherLocations: true,
      },
    ]);
  });

  it('tells what an agent would see and change in each location', async () => {
    const [, brand] = await setup().brandOptions(person);
    const [location] = brand.locations;
    expect(location).toMatchObject({ id: 'loc-1', name: 'Центр' });
    expect(location.sections.length).toBeGreaterThan(0);
    expect(location.actions).toEqual([
      AiAction.BOOKINGS,
      AiAction.CALENDAR_BLOCKS,
      AiAction.REVIEWS,
      AiAction.CLIENT_NOTES,
    ]);
  });

  it('offers nothing to a person who may connect nothing', async () => {
    const staff = authorizeTestToken({
      sub: 'user-2',
      role: UserRole.USER,
      brandMemberships: [],
      locationMemberships: [member('loc-4', 'brand-3', BusinessRole.STAFF)],
    });
    await expect(setup().brandOptions(staff)).resolves.toEqual([]);
  });
});
