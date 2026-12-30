import { availabilityServiceOf } from '../../testing/availability-service.testing.js';

const at = (time: string, day = 20) =>
  new Date(`2026-11-${day}T${time}:00.000Z`);
const line = (
  staffIds: string[],
  startAt: Date,
  serviceMinutes = 60,
  bufferMinutes = 0,
) => ({
  candidates: staffIds.map((id) => ({ id })),
  startAt,
  serviceMinutes,
  bufferMinutes,
});

/** Anna, Boris and Vera work 09:00-18:00 on the 20th, Anna on the 21st too. */
function setup(booked: { staffId: string; startAt: Date; endAt: Date }[] = []) {
  const shift = (staffId: string, date: string) => ({
    staffId,
    date,
    startMinute: 540,
    endMinute: 1080,
  });
  const schedule = {
    effectiveShifts: vi
      .fn()
      .mockResolvedValue([
        ...['anna', 'boris', 'vera'].map((id) => shift(id, '2026-11-20')),
        shift('anna', '2026-11-21'),
      ]),
  };
  const occupancy = { listBooked: vi.fn().mockResolvedValue(booked) };
  const service = availabilityServiceOf({
    db: { calendarEvent: { findMany: vi.fn().mockResolvedValue([]) } },
    staff: {},
    schedule,
    locations: {},
    occupancy,
  });
  const free = async (lines: ReturnType<typeof line>[]) =>
    (await service.freeStaffByLine('location-1', lines, 'UTC')).map((group) =>
      group.map((staff) => staff.id),
    );
  return { free, schedule, occupancy };
}

describe('CalendarAvailabilityService.freeStaffByLine', () => {
  it('checks each line by its own candidates and time in one read', async () => {
    const { free, schedule, occupancy } = setup([
      { staffId: 'anna', startAt: at('10:00'), endAt: at('11:00') },
    ]);
    expect(
      await free([
        line(['anna', 'boris'], at('10:00')),
        line(['anna', 'vera'], at('11:00')),
      ]),
    ).toEqual([['boris'], ['anna', 'vera']]);
    expect(schedule.effectiveShifts).toHaveBeenCalledOnce();
    expect(occupancy.listBooked).toHaveBeenCalledOnce();
    expect(occupancy.listBooked.mock.calls[0][0].staffIds).toEqual([
      'anna',
      'boris',
      'vera',
    ]);
  });

  it('needs the service of the line inside the shift and cuts only its buffer', async () => {
    const { free } = setup();
    expect(
      await free([
        line(['anna'], at('17:00'), 60, 30),
        line(['anna'], at('17:30'), 60),
      ]),
    ).toEqual([['anna'], []]);
  });

  it('reads the days of all lines and checks each line on its own day', async () => {
    const { free, schedule } = setup();
    expect(
      await free([
        line(['anna', 'boris'], at('10:00', 21)),
        line(['anna', 'boris'], at('10:00', 20)),
      ]),
    ).toEqual([['anna'], ['anna', 'boris']]);
    expect(schedule.effectiveShifts.mock.calls[0].slice(1, 3)).toEqual([
      '2026-11-20',
      '2026-11-21',
    ]);
  });

  it('keeps a line without candidates empty and reads nothing when all are', async () => {
    const { free, schedule } = setup();
    expect(await free([line([], at('10:00'))])).toEqual([[]]);
    expect(schedule.effectiveShifts).not.toHaveBeenCalled();
    expect(
      await free([line([], at('10:00')), line(['vera'], at('10:00'))]),
    ).toEqual([[], ['vera']]);
  });
});
