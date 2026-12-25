import { MovePreviewService } from './move-preview.service.js';

const booking = { id: 'b1', locationId: 'loc' };
const move = { startAt: '2026-12-05T14:30:00', staffId: 'maria' };
/** 14:30 in Minsk. */
const movedTo = new Date('2026-12-05T11:30:00Z');
const NOW = new Date('2026-12-04T09:00:00Z');

function setup(ownStaffId?: string) {
  const calendar = {
    getManualAvailableSlots: vi.fn(async () => [
      { date: '2026-12-05', slots: [{ time: '14:30' }] },
    ]),
  };
  const bookings = {
    findByIdInLocation: vi.fn(async () => booking),
    draftUpdate: vi.fn(async () => ({ ...booking, startAt: movedTo })),
  };
  const access = { assertManageParticipant: vi.fn(async () => ownStaffId) };
  const notices = {
    knownBooking: vi.fn(async () => 'known'),
    expectedNotice: vi.fn(async (): Promise<object | null> => ({})),
  };
  return {
    calendar,
    bookings,
    access,
    notices,
    service: new MovePreviewService(
      calendar as never,
      bookings as never,
      access as never,
      notices as never,
    ),
  };
}

describe('MovePreviewService', () => {
  it('asks the slots without the booking itself, for the person who may see them', async () => {
    const { service, calendar } = setup('olga');
    await expect(
      service.preview('loc', 'b1', move, {} as never, NOW),
    ).resolves.toEqual({ available: true, notifiesClient: true });
    expect(calendar.getManualAvailableSlots).toHaveBeenCalledWith(
      'loc',
      {
        bookingId: 'b1',
        staffId: 'maria',
        from: '2026-12-05',
        to: '2026-12-05',
      },
      'olga',
    );
  });

  it('a taken time is not available', async () => {
    const { service } = setup();
    await expect(
      service.preview(
        'loc',
        'b1',
        { startAt: '2026-12-05T15:00:00' },
        {} as never,
        NOW,
      ),
    ).resolves.toMatchObject({ available: false });
  });

  it.each([
    ['the start is right now', movedTo, false],
    ['the start has passed', new Date(movedTo.getTime() + 1), false],
    ['the start is ahead', new Date(movedTo.getTime() - 1), true],
  ])('%s', async (_name, now, available) => {
    const { service } = setup();
    await expect(
      service.preview('loc', 'b1', move, {} as never, now),
    ).resolves.toMatchObject({ available });
  });

  it('whether the client hears of it is decided by the rule of the notices on the moved booking', async () => {
    const { service, notices } = setup();
    notices.expectedNotice.mockResolvedValue(null);
    await expect(
      service.preview('loc', 'b1', move, {} as never, NOW),
    ).resolves.toMatchObject({ notifiesClient: false });
    expect(notices.expectedNotice).toHaveBeenCalledWith(
      'known',
      expect.objectContaining({ startAt: movedTo }),
      NOW,
    );
  });

  it('refuses as the move would, before anything is read', async () => {
    const { service, access, calendar } = setup();
    access.assertManageParticipant.mockRejectedValue(new Error('403'));
    await expect(
      service.preview('loc', 'b1', move, {} as never, NOW),
    ).rejects.toThrow('403');
    expect(calendar.getManualAvailableSlots).not.toHaveBeenCalled();
  });
});
