import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ClientBookingHistoryRequestDto } from './client-booking-history-request.dto.js';

async function errorsOf(query: Record<string, unknown>): Promise<string[]> {
  const errors = await validate(
    plainToInstance(ClientBookingHistoryRequestDto, query),
  );
  return errors.map((error) => error.property).sort();
}

describe('ClientHistoryRequestDto', () => {
  it('accepts an empty query and valid filters', async () => {
    expect(await errorsOf({})).toEqual([]);
    expect(
      await errorsOf({
        page: '2',
        pageSize: '100',
        orderBy: 'AMOUNT',
        orderDirection: 'asc',
        locationId: '8f14e45f-ceea-467a-9575-1b9fc0b2f5d1',
        dateFrom: '2026-11-01',
        dateTo: '2026-11-30',
        timezone: 'Europe/Minsk',
        status: 'COMPLETED',
      }),
    ).toEqual([]);
  });

  it('rejects bad dates, zone, enums, ids and page sizes', async () => {
    expect(await errorsOf({ dateFrom: '2026-02-30' })).toEqual(['dateFrom']);
    expect(await errorsOf({ dateTo: '2026-11-1' })).toEqual(['dateTo']);
    expect(await errorsOf({ timezone: 'Mars/Base' })).toEqual(['timezone']);
    expect(await errorsOf({ orderBy: 'PRICE' })).toEqual(['orderBy']);
    expect(await errorsOf({ status: 'DONE' })).toEqual(['status']);
    expect(await errorsOf({ locationId: 'not-a-uuid' })).toEqual([
      'locationId',
    ]);
    expect(await errorsOf({ pageSize: '101' })).toEqual(['pageSize']);
    expect(await errorsOf({ page: '0' })).toEqual(['page']);
  });

  it('rejects a range that ends before it starts', async () => {
    expect(
      await errorsOf({ dateFrom: '2026-11-10', dateTo: '2026-11-09' }),
    ).toEqual(['dateTo']);
    expect(
      await errorsOf({ dateFrom: '2026-11-10', dateTo: '2026-11-10' }),
    ).toEqual([]);
  });
});
