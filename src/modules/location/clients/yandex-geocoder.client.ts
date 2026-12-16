import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { firstValueFrom } from 'rxjs';
import {
  YANDEX_GEOCODER_TIMEOUT_MS,
  YANDEX_GEOCODER_URL,
} from '../constants/location-geocode.constants.js';
import { GeocoderStatus } from '../enums/geocoder-status.enum.js';
import type { GeocoderOutcome } from '../interfaces/geocoder-outcome.interface.js';
import type { YandexGeocoderResponse } from '../interfaces/yandex-geocoder-response.interface.js';

/** Yandex HTTP Geocoder API 1.x: the coordinates of one address text. */
@Injectable()
export class YandexGeocoderClient {
  constructor(private readonly http: HttpService) {}

  /**
   * FOUND with the first match, NOT_FOUND for no match, REJECTED for 401/403 and RATE_LIMITED for
   * 429. A network error, a timeout and any other status are thrown: the caller retries.
   */
  async geocode(query: string, apiKey: string): Promise<GeocoderOutcome> {
    const response = await firstValueFrom(
      this.http.get<YandexGeocoderResponse>(YANDEX_GEOCODER_URL, {
        params: {
          apikey: apiKey,
          geocode: query,
          format: 'json',
          results: 1,
          lang: 'ru_RU',
        },
        timeout: YANDEX_GEOCODER_TIMEOUT_MS,
        validateStatus: () => true,
      }),
    );
    if (response.status === 401 || response.status === 403)
      return { status: GeocoderStatus.REJECTED };
    if (response.status === 429) return { status: GeocoderStatus.RATE_LIMITED };
    if (response.status !== 200)
      throw new Error(`Yandex geocoder answered ${response.status}`);
    return this.firstMatch(response.data);
  }

  /** `pos` is «longitude latitude». */
  private firstMatch(data: YandexGeocoderResponse): GeocoderOutcome {
    const pos =
      data?.response?.GeoObjectCollection?.featureMember?.[0]?.GeoObject?.Point
        ?.pos;
    const [longitude, latitude] = (pos ?? '').split(' ').map(Number);
    if (!pos || !Number.isFinite(longitude) || !Number.isFinite(latitude))
      return { status: GeocoderStatus.NOT_FOUND };
    return { status: GeocoderStatus.FOUND, latitude, longitude };
  }
}
