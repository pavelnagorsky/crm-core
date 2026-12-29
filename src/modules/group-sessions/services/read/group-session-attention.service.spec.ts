import { StaffStatus } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { SessionStaffProblem } from '../../enums/session-staff-problem.enum.js';
import { GroupSessionAttentionService } from './group-session-attention.service.js';

const now = new Date('2026-12-17T08:00:00Z');
const row = (
  id: string,
  startAt: string,
  staff: { status?: StaffStatus; services?: string[] } = {},
) => ({
  id,
  staffId: `staff-${id}`,
  serviceId: 'yoga',
  startAt: new Date(startAt),
  endAt: new Date(new Date(startAt).getTime() + 3_600_000),
  service: { title: 'Хатха-йога' },
  staff: {
    name: 'Анна Соколова',
    status: staff.status ?? StaffStatus.ACTIVE,
    staffServices: (staff.services ?? ['yoga']).map((serviceId) => ({
      serviceId,
    })),
  },
});

function setup(rows: ReturnType<typeof row>[], busy: string[] = []) {
  const calendar = {
    staffTimeConflicts: vi.fn(async () =>
      rows.filter((item) => busy.includes(item.id)).map((item) => ({ item })),
    ),
  };
  const db = { groupSession: { findMany: vi.fn().mockResolvedValue(rows) } };
  return {
    service: new GroupSessionAttentionService(testDb(db), calendar as never),
    calendar,
  };
}

describe('GroupSessionAttentionService', () => {
  it('counts sessions whose staff member cannot lead them and names the first with its reason', async () => {
    const { service } = setup(
      [
        row('fine', '2026-12-18T16:00:00Z'),
        row('busy', '2026-12-19T16:00:00Z'),
        row('gone', '2026-12-20T16:00:00Z', { status: StaffStatus.INACTIVE }),
        row('other', '2026-12-21T16:00:00Z', { services: ['stretching'] }),
      ],
      ['busy'],
    );
    expect(await service.read('location', 'UTC', now)).toEqual({
      count: 3,
      first: {
        sessionId: 'busy',
        serviceTitle: 'Хатха-йога',
        staffName: 'Анна Соколова',
        startAt: new Date('2026-12-19T16:00:00Z'),
        problem: SessionStaffProblem.BUSY,
      },
    });
  });

  it.each([
    [{ status: StaffStatus.INACTIVE }, SessionStaffProblem.INACTIVE],
    [{ services: [] }, SessionStaffProblem.NOT_PERFORMING],
  ])('%j → %s', async (staff, problem) => {
    const { service } = setup([row('one', '2026-12-18T16:00:00Z', staff)]);
    expect((await service.read('location', 'UTC', now)).first?.problem).toBe(
      problem,
    );
  });

  it('does not read the calendar without sessions', async () => {
    const { service, calendar } = setup([]);
    expect(await service.read('location', 'UTC', now)).toEqual({
      count: 0,
      first: null,
    });
    expect(calendar.staffTimeConflicts).not.toHaveBeenCalled();
  });
});
