import { BusinessRole } from '@prisma/client';
import { userBusinesses } from './user-businesses.js';

describe('userBusinesses', () => {
  const role = (
    brandId: string,
    locationId: string | null,
    value: BusinessRole,
  ) => ({
    userId: 'u',
    brandId,
    locationId,
    role: value,
    createdAt: new Date(),
  });
  const brands = new Map([
    ['gone', { name: 'А', deletedAt: new Date() }],
    ['live', { name: 'Б', deletedAt: null }],
  ]);

  it('joins the roles of a business and takes the highest', () => {
    const [first, second] = userBusinesses(
      [
        role('gone', null, BusinessRole.OWNER),
        role('live', 'l1', BusinessRole.STAFF),
        role('live', null, BusinessRole.MANAGER),
        role('unknown', null, BusinessRole.OWNER),
      ],
      brands,
      new Map([['l1', 'Центр']]),
    );
    expect(first).toMatchObject({
      brandId: 'live',
      role: BusinessRole.MANAGER,
      brandRole: BusinessRole.MANAGER,
      locations: [{ locationId: 'l1', name: 'Центр', role: 'STAFF' }],
    });
    expect(second.brandId).toBe('gone');
  });
});
