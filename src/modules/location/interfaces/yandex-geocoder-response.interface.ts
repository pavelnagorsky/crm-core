/** The part of the Yandex HTTP Geocoder 1.x answer (format=json) the app reads. */
export interface YandexGeocoderResponse {
  response?: {
    GeoObjectCollection?: {
      featureMember?: {
        GeoObject?: { Point?: { pos?: string } };
      }[];
    };
  };
}
