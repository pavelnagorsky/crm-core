import {
  locationCoordinatesPending,
  locationGeocodeQuery,
} from './location-geocode-query.js';

const base = {
  countryCode: 'BY',
  city: 'Минск',
  addressLine: 'пр-т Победителей 9',
};

describe('location geocode query', () => {
  it('joins country, city and address', () => {
    expect(locationGeocodeQuery(base)).toBe(
      'Беларусь, Минск, пр-т Победителей 9',
    );
  });

  it('leaves empty parts out', () => {
    expect(locationGeocodeQuery({ ...base, city: null })).toBe(
      'Беларусь, пр-т Победителей 9',
    );
  });

  it('is null without a street address', () => {
    expect(locationGeocodeQuery({ ...base, addressLine: null })).toBeNull();
    expect(locationGeocodeQuery({ ...base, addressLine: '  ' })).toBeNull();
  });

  it('is pending while the looked up query differs', () => {
    expect(locationCoordinatesPending({ ...base, geocodedQuery: null })).toBe(
      true,
    );
    expect(
      locationCoordinatesPending({ ...base, geocodedQuery: 'other' }),
    ).toBe(true);
    expect(
      locationCoordinatesPending({
        ...base,
        geocodedQuery: 'Беларусь, Минск, пр-т Победителей 9',
      }),
    ).toBe(false);
  });

  it('is not pending without an address', () => {
    expect(
      locationCoordinatesPending({
        ...base,
        addressLine: null,
        geocodedQuery: null,
      }),
    ).toBe(false);
  });
});
