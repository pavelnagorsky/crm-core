import { ForbiddenException } from '@nestjs/common';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Write, removeGrant } from '../../../access/utils/permission.js';
import { tokenPayload } from '../../../auth/testing/factories/token-payload.factory.js';
import { StaffAccessService } from '../../../staff/services/staff-access.service.js';
import { CalendarBlockAccessService } from './calendar-block-access.service.js';

describe('CalendarBlockAccessService', () => {
  const staff = {
    resolveOwnProfile: vi.fn(async () => ({ id: 'anna' })),
  };
  const events = { findInLocation: vi.fn() };
  const access = new CalendarBlockAccessService(
    new StaffAccessService(staff as never),
    events as never,
  );
  const master = tokenPayload('STAFF');
  const manager = tokenPayload('MANAGER');
  const mine = { staffId: 'anna', createdByUserId: master.sub };

  beforeEach(() => vi.clearAllMocks());

  it('calendar.blocks: anything in the location', async () => {
    events.findInLocation.mockResolvedValue({
      staffId: null,
      createdByUserId: null,
    });
    await access.assertCreate(manager, 'location-1', undefined);
    await access.assertCreate(manager, 'location-1', ['anna', 'boris']);
    await access.assertChange(manager, 'location-1', 'block', 'boris');
    expect(staff.resolveOwnProfile).not.toHaveBeenCalled();
  });

  it('own right: a block on the caller alone', async () => {
    await expect(
      access.assertCreate(master, 'location-1', ['anna']),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['the whole location', undefined],
    ['the whole location by an empty list', []],
    ['another master', ['boris']],
    ['the caller and another', ['anna', 'boris']],
  ])('own right: refuses to create for %s', async (_case, staffIds) => {
    await expect(
      access.assertCreate(master, 'location-1', staffIds),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('own right: changes what the caller closed for themselves', async () => {
    events.findInLocation.mockResolvedValue(mine);
    await access.assertChange(master, 'location-1', 'block');
    await access.assertChange(master, 'location-1', 'block', 'anna');
  });

  it.each([
    ['a block somebody else made', { ...mine, createdByUserId: 'owner' }],
    ['a block without an author', { ...mine, createdByUserId: null }],
    ['a block of another master', { ...mine, staffId: 'boris' }],
    ['a block of the whole location', { ...mine, staffId: null }],
  ])('own right: refuses %s', async (_case, block) => {
    events.findInLocation.mockResolvedValue(block);
    await expect(
      access.assertChange(master, 'location-1', 'block'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each(['boris', null])(
    'own right: refuses to move the block to %s',
    async (movedTo) => {
      events.findInLocation.mockResolvedValue(mine);
      await expect(
        access.assertChange(master, 'location-1', 'block', movedTo),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

  it('refuses without either right', async () => {
    const token = tokenPayload('STAFF');
    removeGrant(
      token.permissions!['L:location-1'],
      Write(Claim.CALENDAR_BLOCKS_OWN),
    );
    await expect(
      access.assertCreate(token, 'location-1', ['anna']),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
