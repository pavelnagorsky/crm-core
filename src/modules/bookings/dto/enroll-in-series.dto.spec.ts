import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { EnrollInSeriesDto } from './enroll-in-series.dto.js';

describe('EnrollInSeriesDto', () => {
  const errors = async (fields: object) =>
    (
      await validate(plainToInstance(EnrollInSeriesDto, fields), {
        whitelist: true,
      })
    ).map((error) => error.property);

  it('takes a stored client without contacts', async () => {
    expect(
      await errors({
        clientId: 'a3342b3d-0b6c-489e-b033-b9a50d4b1adb',
        email: null,
        partySize: 1,
      }),
    ).toEqual([]);
  });

  it('needs the name and phone of a new client', async () => {
    expect(await errors({ partySize: 1 })).toEqual(['firstName', 'phone']);
    expect(
      await errors({ firstName: 'Анна', phone: '+375291112233', partySize: 1 }),
    ).toEqual([]);
  });
});
