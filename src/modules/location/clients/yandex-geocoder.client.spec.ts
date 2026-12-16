import { of, throwError } from 'rxjs';
import { GeocoderStatus } from '../enums/geocoder-status.enum.js';
import { YandexGeocoderClient } from './yandex-geocoder.client.js';

describe('YandexGeocoderClient', () => {
  const http = { get: vi.fn() };
  const client = new YandexGeocoderClient(http as never);
  const answer = (status: number, data: unknown = {}) =>
    http.get.mockReturnValue(of({ status, data }));

  beforeEach(() => vi.resetAllMocks());

  it('reads "longitude latitude" of the first match', async () => {
    answer(200, {
      response: {
        GeoObjectCollection: {
          featureMember: [{ GeoObject: { Point: { pos: '27.56 53.9' } } }],
        },
      },
    });
    await expect(client.geocode('q', 'key')).resolves.toEqual({
      status: GeocoderStatus.FOUND,
      latitude: 53.9,
      longitude: 27.56,
    });
    expect(http.get).toHaveBeenCalledWith(
      'https://geocode-maps.yandex.ru/1.x/',
      expect.objectContaining({
        timeout: 3000,
        params: {
          apikey: 'key',
          geocode: 'q',
          format: 'json',
          results: 1,
          lang: 'ru_RU',
        },
      }),
    );
  });

  it('is NOT_FOUND without a match', async () => {
    answer(200, { response: { GeoObjectCollection: { featureMember: [] } } });
    await expect(client.geocode('q', 'key')).resolves.toEqual({
      status: GeocoderStatus.NOT_FOUND,
    });
  });

  it.each([
    [401, GeocoderStatus.REJECTED],
    [403, GeocoderStatus.REJECTED],
    [429, GeocoderStatus.RATE_LIMITED],
  ])('maps status %i', async (status, expected) => {
    answer(status);
    await expect(client.geocode('q', 'key')).resolves.toEqual({
      status: expected,
    });
  });

  it('throws on 5xx and on a network error', async () => {
    answer(503);
    await expect(client.geocode('q', 'key')).rejects.toThrow('503');
    http.get.mockReturnValue(throwError(() => new Error('timeout of 3000ms')));
    await expect(client.geocode('q', 'key')).rejects.toThrow('timeout');
  });
});
