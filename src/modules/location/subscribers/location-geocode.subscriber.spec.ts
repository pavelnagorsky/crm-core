import { LocationGeocodeResult } from '../enums/location-geocode-result.enum.js';
import { LocationGeocodeSubscriber } from './location-geocode.subscriber.js';

describe('LocationGeocodeSubscriber', () => {
  const geocoding = { geocode: vi.fn() };
  const subscriber = new LocationGeocodeSubscriber(geocoding as never);
  const event = { data: { locationId: 'loc-1' } } as never;

  beforeEach(() => vi.resetAllMocks());

  it.each([
    LocationGeocodeResult.DONE,
    LocationGeocodeResult.SKIPPED,
    LocationGeocodeResult.REJECTED,
  ])('finishes the job on %s', async (result) => {
    geocoding.geocode.mockResolvedValue(result);
    await expect(subscriber.onLocationChanged(event)).resolves.toBeUndefined();
    expect(geocoding.geocode).toHaveBeenCalledWith('loc-1');
  });

  it('fails the job on 429 so pg-boss retries it', async () => {
    geocoding.geocode.mockResolvedValue(LocationGeocodeResult.RATE_LIMITED);
    await expect(subscriber.onLocationChanged(event)).rejects.toThrow('429');
  });
});
