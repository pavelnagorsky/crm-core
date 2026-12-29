import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { GeocoderStatus } from '../enums/geocoder-status.enum.js';
import { LocationGeocodeResult } from '../enums/location-geocode-result.enum.js';
import { LocationGeocodingService } from './location-geocoding.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';

const QUERY = 'Беларусь, Минск, пр-т Победителей 9';

describe('LocationGeocodingService', () => {
  const stored = {
    countryCode: 'BY',
    city: 'Минск',
    addressLine: 'пр-т Победителей 9',
    geocodedQuery: null as string | null,
    latitude: null as number | null,
    longitude: null as number | null,
  };
  const db = {
    location: { findFirst: vi.fn(), updateMany: vi.fn() },
  };
  const config = { get: vi.fn() };
  const cache = { invalidate: vi.fn() };
  const client = { geocode: vi.fn() };
  const service = new LocationGeocodingService(
    testDb(db),
    config as never,
    cache as never,
    client as never,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    config.get.mockReturnValue('key');
    db.location.findFirst.mockResolvedValue({ ...stored });
    db.location.updateMany.mockResolvedValue({ count: 1 });
    client.geocode.mockResolvedValue({
      status: GeocoderStatus.FOUND,
      latitude: 53.9,
      longitude: 27.56,
    });
  });

  it('saves coordinates of the current address and drops the cache', async () => {
    await expect(service.geocode('loc-1')).resolves.toBe(
      LocationGeocodeResult.DONE,
    );
    expect(client.geocode).toHaveBeenCalledWith(QUERY, 'key');
    expect(db.location.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 'loc-1',
        city: 'Минск',
        addressLine: 'пр-т Победителей 9',
      }),
      data: { latitude: 53.9, longitude: 27.56, geocodedQuery: QUERY },
    });
    expect(cache.invalidate).toHaveBeenCalledWith(
      CacheDependency.locationSettings('loc-1'),
    );
  });

  it('stores null coordinates when the address is not found', async () => {
    client.geocode.mockResolvedValue({ status: GeocoderStatus.NOT_FOUND });
    await service.geocode('loc-1');
    expect(db.location.updateMany.mock.calls[0][0].data).toEqual({
      latitude: null,
      longitude: null,
      geocodedQuery: QUERY,
    });
  });

  it('writes nothing when the address changed during the request', async () => {
    db.location.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.geocode('loc-1')).resolves.toBe(
      LocationGeocodeResult.SKIPPED,
    );
    expect(cache.invalidate).not.toHaveBeenCalled();
  });

  it('clears coordinates when the address was erased', async () => {
    db.location.findFirst.mockResolvedValue({
      ...stored,
      addressLine: null,
      geocodedQuery: QUERY,
      latitude: 53.9,
      longitude: 27.56,
    });
    await expect(service.geocode('loc-1')).resolves.toBe(
      LocationGeocodeResult.DONE,
    );
    expect(client.geocode).not.toHaveBeenCalled();
    expect(db.location.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'loc-1', addressLine: null }),
      data: { latitude: null, longitude: null, geocodedQuery: null },
    });
  });

  it('does nothing for an erased address that has no coordinates', async () => {
    db.location.findFirst.mockResolvedValue({ ...stored, addressLine: null });
    await expect(service.geocode('loc-1')).resolves.toBe(
      LocationGeocodeResult.SKIPPED,
    );
    expect(db.location.updateMany).not.toHaveBeenCalled();
  });

  it('exits without a key', async () => {
    config.get.mockReturnValue(undefined);
    await expect(service.geocode('loc-1')).resolves.toBe(
      LocationGeocodeResult.SKIPPED,
    );
    expect(client.geocode).not.toHaveBeenCalled();
    expect(db.location.updateMany).not.toHaveBeenCalled();
  });

  it('is a no-op when the address was looked up already', async () => {
    db.location.findFirst.mockResolvedValue({
      ...stored,
      geocodedQuery: QUERY,
    });
    await expect(service.geocode('loc-1')).resolves.toBe(
      LocationGeocodeResult.SKIPPED,
    );
    expect(client.geocode).not.toHaveBeenCalled();
    expect(db.location.updateMany).not.toHaveBeenCalled();
  });

  it('reports 429 and writes nothing', async () => {
    client.geocode.mockResolvedValue({ status: GeocoderStatus.RATE_LIMITED });
    await expect(service.geocode('loc-1')).resolves.toBe(
      LocationGeocodeResult.RATE_LIMITED,
    );
    expect(db.location.updateMany).not.toHaveBeenCalled();
  });

  it('reports a rejected key and writes nothing', async () => {
    client.geocode.mockResolvedValue({ status: GeocoderStatus.REJECTED });
    await expect(service.geocode('loc-1')).resolves.toBe(
      LocationGeocodeResult.REJECTED,
    );
    expect(db.location.updateMany).not.toHaveBeenCalled();
  });

  it('lets a network error through for a retry', async () => {
    client.geocode.mockRejectedValue(new Error('timeout'));
    await expect(service.geocode('loc-1')).rejects.toThrow('timeout');
  });

  it('skips an unknown location', async () => {
    db.location.findFirst.mockResolvedValue(null);
    await expect(service.geocode('loc-1')).resolves.toBe(
      LocationGeocodeResult.SKIPPED,
    );
  });
});
