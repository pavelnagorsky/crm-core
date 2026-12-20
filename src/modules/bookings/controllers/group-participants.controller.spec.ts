import { ForbiddenException } from '@nestjs/common';
import { GroupParticipantsController } from './group-participants.controller.js';

const token = {
  sub: 'user-1',
  locationMemberships: [],
  brandMemberships: [],
} as never;
const booking = {
  id: 'b1',
  locationId: 'loc-1',
  version: 3,
  groupSessionId: 's-own',
  items: [{ serviceId: 'yoga', staffId: 'anna' }],
};

function setup(ownStaffId: string | undefined) {
  const read = {
    findByIdInLocation: vi.fn(async () => booking),
    versionOf: vi.fn(async () => 4),
  };
  const access = {
    assertEdit: vi.fn(async () => undefined),
    createStaffId: vi.fn(async () => ownStaffId),
    assertManageSession: vi.fn(
      async (_token: unknown, session: { staffId: string }) => {
        if (ownStaffId && session.staffId !== ownStaffId)
          throw new ForbiddenException('Access denied');
        return ownStaffId;
      },
    ),
  };
  const participants = { moveToSession: vi.fn(async () => booking) };
  const moveTargets = { list: vi.fn(async () => []) };
  const sessions = {
    forBooking: vi.fn(async (_locationId: string, id: string) => ({
      id,
      locationId: 'loc-1',
      staffId: id === 's-colleague' ? 'oleg' : 'anna',
    })),
  };
  const controller = new GroupParticipantsController(
    read as never,
    access as never,
    participants as never,
    {} as never,
    {
      knownBooking: vi.fn(async () => null),
      expectedNotice: vi.fn(async () => null),
    } as never,
    moveTargets as never,
    sessions as never,
  );
  return { controller, participants, moveTargets };
}

describe('GroupParticipantsController: booking.own', () => {
  it('does not move a participant into a session of a colleague', async () => {
    const { controller, participants } = setup('anna');
    await expect(
      controller.moveToSession(
        'loc-1',
        'b1',
        { groupSessionId: 's-colleague', expectedVersion: 3 },
        token,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(participants.moveToSession).not.toHaveBeenCalled();
  });

  it('moves into an own session', async () => {
    const { controller, participants } = setup('anna');
    await controller.moveToSession(
      'loc-1',
      'b1',
      { groupSessionId: 's-next', expectedVersion: 3 },
      token,
    );
    expect(participants.moveToSession).toHaveBeenCalledTimes(1);
  });

  it('lists only own sessions to move to', async () => {
    const { controller, moveTargets } = setup('anna');
    const range = { from: '2026-12-21', to: '2026-12-27' };
    await controller.moveSessions('loc-1', 'b1', range, token);
    expect(moveTargets.list).toHaveBeenCalledWith(booking, range, 'anna');
  });
});
