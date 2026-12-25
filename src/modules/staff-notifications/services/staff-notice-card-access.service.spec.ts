import { StaffNotificationKind, UserRole } from '@prisma/client';
import { StaffNoticeCardAccess } from './staff-notice-card-access.service.js';

const card = (onRequest: boolean) =>
  ({
    locationId: 'loc',
    brandId: 'brand',
    payload: {
      onRequest,
      coalesce: false,
      data: { kind: StaffNotificationKind.BOOKING_REQUESTED },
    },
  }) as never;

/** A person without a place in the team. */
const viewer = (permissions: object, onRequest: boolean) =>
  new StaffNoticeCardAccess(
    {
      userAccess: async () => ({
        role: UserRole.USER,
        brandMemberships: [],
        locationMemberships: [],
        permissions,
      }),
      staffNotificationAccess: async () => null,
    } as never,
    {} as never,
  ).viewer(card(onRequest), 'u');

describe('a card for a person outside the team', () => {
  const admin = { '*': ['*'] };

  it('is there for an administrator of Klendo who asked for it', async () => {
    await expect(viewer(admin, true)).resolves.toMatchObject({
      principal: { sub: 'u' },
      bookings: 'ALL',
    });
  });

  it.each([
    ['a notification, although an administrator', admin, false],
    ['anybody else', {}, true],
  ])('is not there: %s', async (_, permissions, onRequest) => {
    await expect(viewer(permissions, onRequest)).resolves.toBeNull();
  });
});
