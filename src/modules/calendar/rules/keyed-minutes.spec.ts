import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AvailableSlotsRequestDto } from '../dto/available-slots-request.dto.js';
import { parseKeyedMinutes } from './keyed-minutes.js';

const POOL = '3f2b1c4e-0000-4000-8000-000000000001';
const BAR = '3f2b1c4e-0000-4000-8000-000000000002';

describe('durations of a slot request', () => {
  it('parses one pair, a list and a repeated parameter', () => {
    expect(parseKeyedMinutes(`${POOL}:120`, 'serviceId')).toEqual([
      { serviceId: POOL, minutes: 120 },
    ]);
    expect(
      parseKeyedMinutes(`${POOL}:120,${BAR}:60`, 'serviceId'),
    ).toHaveLength(2);
    expect(
      parseKeyedMinutes([`${POOL}:120`, `${BAR}:60`], 'serviceId'),
    ).toEqual([
      { serviceId: POOL, minutes: 120 },
      { serviceId: BAR, minutes: 60 },
    ]);
    expect(parseKeyedMinutes('', 'serviceId')).toBeUndefined();
  });

  it('turns one element into a valid list on the DTO', async () => {
    const dto = plainToInstance(AvailableSlotsRequestDto, {
      serviceIds: POOL,
      durations: `${POOL}:120`,
    });
    expect(dto.durations).toEqual([{ serviceId: POOL, minutes: 120 }]);
    expect(await validate(dto)).toEqual([]);
  });

  it('refuses a malformed pair', async () => {
    const dto = plainToInstance(AvailableSlotsRequestDto, {
      serviceIds: POOL,
      durations: `${POOL}`,
    });
    expect(await validate(dto)).not.toEqual([]);
  });
});
