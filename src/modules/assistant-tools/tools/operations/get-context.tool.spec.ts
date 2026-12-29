import { AiAccessLevel, BusinessRole } from '@prisma/client';
import { GetContextTool } from './get-context.tool.js';
import {
  LOCATION,
  LOCATION_ID,
  runContext,
} from './testing/operations-tool-context.js';

const OTHER_ID = '00000000-0000-4000-8000-000000000002';

function setup(profiles: { id: string; locationId: string }[] = []) {
  const locations = {
    findActiveByIds: vi.fn(async (ids: string[]) =>
      [LOCATION].filter((location) => ids.includes(location.id)),
    ),
  };
  const brands = { findName: vi.fn(async () => 'Салон «Локон»') };
  const staff = { accessProfilesForUser: vi.fn(async () => profiles) };
  return {
    locations,
    tool: new GetContextTool(
      locations as never,
      brands as never,
      staff as never,
    ),
  };
}

describe('GetContextTool', () => {
  it('lists the readable locations with today, sections and ids', async () => {
    const { tool, locations } = setup();
    // The executor found no grants in the second location: it is not listed.
    const result = await tool.run(
      {},
      runContext(BusinessRole.OWNER, {
        locationIds: [LOCATION_ID, OTHER_ID],
        readableLocationIds: [LOCATION_ID],
        location: undefined,
      }),
    );
    expect(locations.findActiveByIds).toHaveBeenCalledWith([LOCATION_ID]);
    expect(result.text).toContain('Бренд: Салон «Локон».');
    expect(result.text).toContain(
      'Доступ: только смотреть, менять в Klendo ничего нельзя.',
    );
    expect(result.text).toContain(
      `Локон, Минск, ул. Ленина, 1. Часовой пояс Europe/Minsk, валюта BYN. [location_id=${LOCATION_ID}]`,
    );
    expect(result.text).toContain(
      'Сегодня вторник, 22 декабря (2026-12-22), сейчас 15:00.',
    );
    expect(result.text).toContain(
      'Ближайшие дни: ср 2026-12-23, чт 2026-12-24,',
    );
    expect(result.text).toContain('пн 2027-01-04.');
    expect(result.text).not.toContain('Человек сам работает');
    expect(result.text).toContain(
      'записи и календарь (get_day, list_bookings, find_free_slots)',
    );
    expect(result.text).toContain('услуги и цены (list_services)');
    expect(result.text).not.toContain('Можно менять');
    expect(result.text).not.toMatch(/undefined|null|NaN/);
  });

  it('marks own-only sections of a master and the write level', async () => {
    const { tool } = setup();
    const result = await tool.run(
      {},
      runContext(BusinessRole.STAFF, { level: AiAccessLevel.WRITE }),
    );
    expect(result.text).toContain('Доступ: смотреть и менять.');
    expect(result.text).toContain(
      'записи и календарь, только свои (get_day, list_bookings, find_free_slots)',
    );
    expect(result.text).toContain(
      'Можно менять: создать, перенести, подтвердить и отменить запись, отметить неявку, только свои (create_booking, move_booking, confirm_booking, cancel_booking, mark_no_show); закрыть и открыть время сотрудника, только свои (block_time, unblock_time).',
    );
  });

  it('names the staff card of the person', async () => {
    const { tool } = setup([
      { id: OTHER_ID, locationId: LOCATION_ID },
      { id: 'x', locationId: 'elsewhere' },
    ]);
    const result = await tool.run({}, runContext(BusinessRole.STAFF));
    expect(result.text).toContain(`«мои записи» - его [staff_id=${OTHER_ID}]`);
  });

  it('lists every action of an owner on a write connection', async () => {
    const { tool } = setup();
    const result = await tool.run(
      {},
      runContext(BusinessRole.OWNER, { level: AiAccessLevel.WRITE }),
    );
    expect(result.text).toContain(
      'Можно менять: создать, перенести, подтвердить и отменить запись, отметить неявку (create_booking, move_booking, confirm_booking, cancel_booking, mark_no_show); закрыть и открыть время сотрудника (block_time, unblock_time); ответить на отзыв (reply_to_review); дописать заметку о клиенте (add_client_note).',
    );
  });

  it('says so when no location is left', async () => {
    const { tool } = setup();
    const result = await tool.run(
      {},
      runContext(BusinessRole.OWNER, {
        locationIds: [OTHER_ID],
        readableLocationIds: [],
      }),
    );
    expect(result.text).toBe(
      'Нет доступных филиалов: их закрыли или к ним нет доступа. Проверьте в кабинете Klendo.',
    );
  });
});
