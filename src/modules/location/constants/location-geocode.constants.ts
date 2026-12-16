/** The pg-boss queue that looks up the coordinates of a created or edited location. */
export const LOCATION_GEOCODE_QUEUE = 'location.geocode';

export const YANDEX_GEOCODER_URL = 'https://geocode-maps.yandex.ru/1.x/';
export const YANDEX_GEOCODER_TIMEOUT_MS = 3_000;
/** The env variable with the key of the Yandex HTTP Geocoder; optional: without it no coordinates. */
export const YANDEX_GEOCODER_API_KEY_ENV = 'YANDEX_GEOCODER_API_KEY';
