import { ForbiddenException } from '@nestjs/common';
import { BusinessRole, StaffKind, StaffStatus } from '@prisma/client';
import { ListStaffTool } from './list-staff.tool.js';
import { LOCATION_ID, runContext } from './testing/operations-tool-context.js';
import { testLinks } from '../../testing/test-links.js';

const MARIA = '00000000-0000-4000-8000-0000000000a1';
const OLEG = '00000000-0000-4000-8000-0000000000a2';
const ROOM = '00000000-0000-4000-8000-0000000000a3';

function setup(ownId?: string) {
  const staff = {
    listInLocation: vi.fn(async () => [
      {
        id: MARIA,
        name: 'Мария',
        roleTitle: 'Стилист',
        kind: StaffKind.PERSON,
        status: StaffStatus.ACTIVE,
      },
      {
        id: OLEG,
        name: 'Олег',
        roleTitle: null,
        kind: StaffKind.PERSON,
        status: StaffStatus.ACTIVE,
      },
      {
        id: 'gone',
        name: 'Ушла',
        roleTitle: null,
        kind: StaffKind.PERSON,
        status: StaffStatus.INACTIVE,
      },
      {
        id: ROOM,
        name: 'Кабинет 1',
        roleTitle: null,
        kind: StaffKind.RESOURCE,
        status: StaffStatus.ACTIVE,
      },
    ]),
  };
  const schedule = {
    effectiveShifts: vi.fn(async () => [
      { staffId: MARIA, date: '2026-12-22', startMinute: 600, endMinute: 840 },
      { staffId: MARIA, date: '2026-12-22', startMinute: 900, endMinute: 1140 },
      { staffId: MARIA, date: '2026-12-24', startMinute: 600, endMinute: 1140 },
      { staffId: ROOM, date: '2026-12-23', startMinute: 540, endMinute: 1260 },
    ]),
  };
  const access = {
    resolveStaffId: vi.fn(async () => ownId),
    assertStaff: vi.fn(async (_t: unknown, _l: string, id: string) => {
      if (ownId && id !== ownId) throw new ForbiddenException();
    }),
  };
  const tool = new ListStaffTool(
    staff as never,
    schedule as never,
    access as never,
    testLinks(),
  );
  return { tool, schedule, access };
}

describe('ListStaffTool', () => {
  it('lists active staff and resources with shifts of the days', async () => {
    const { tool, schedule } = setup();
    const result = await tool.run({ days: 3, page: 1 }, runContext());
    expect(schedule.effectiveShifts).toHaveBeenCalledWith(
      LOCATION_ID,
      '2026-12-22',
      '2026-12-24',
      { staffIds: [MARIA, OLEG, ROOM] },
    );
    expect(result.text.split('\n')).toEqual([
      'Сотрудники и ресурсы, Локон. Смены на 22-24 декабря.',
      `Мария (Стилист). Работает: вт 22 декабря 10:00-14:00 и 15:00-19:00; чт 24 декабря 10:00-19:00. [staff_id=${MARIA}]`,
      `Олег. В эти дни не работает. [staff_id=${OLEG}]`,
      `Кабинет 1 (ресурс). Работает: ср 23 декабря 09:00-21:00. [staff_id=${ROOM}]`,
      'Показано 3 из 3.',
      `Проверить: https://klendo.by/app/locations/${LOCATION_ID}/staff`,
    ]);
  });

  it('shows a master only their own card', async () => {
    const { tool } = setup(MARIA);
    const result = await tool.run(
      { days: 1, page: 1 },
      runContext(BusinessRole.STAFF),
    );
    expect(result.text).toContain('Мария');
    expect(result.text).not.toContain('Олег');
  });

  it('checks another card as the cabinet does', async () => {
    const { tool, access } = setup(MARIA);
    await expect(
      tool.run(
        { days: 1, page: 1, staff_id: OLEG },
        runContext(BusinessRole.STAFF),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(access.assertStaff).toHaveBeenCalled();
  });
});
