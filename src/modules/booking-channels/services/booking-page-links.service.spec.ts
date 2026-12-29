import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { BookingPageLinksService } from './booking-page-links.service.js';

describe('BookingPageLinksService.brandPageSlug', () => {
  const findMany = vi.fn();
  const service = new BookingPageLinksService(
    testDb({
      bookingPage: { findMany },
    }),
  );
  const page = (slug: string, scope: BookingPageScope) => ({ slug, scope });

  it('takes the network page before an earlier page of a location', async () => {
    findMany.mockResolvedValue([
      page('nemiga', BookingPageScope.LOCATION),
      page('lokon', BookingPageScope.NETWORK),
    ]);

    await expect(service.brandPageSlug('b1')).resolves.toBe('lokon');
  });

  it('takes the earliest page of a location without a network page', async () => {
    findMany.mockResolvedValue([
      page('nemiga', BookingPageScope.LOCATION),
      page('centre', BookingPageScope.LOCATION),
    ]);

    await expect(service.brandPageSlug('b1')).resolves.toBe('nemiga');
  });

  it('is null without a published page', async () => {
    findMany.mockResolvedValue([]);

    await expect(service.brandPageSlug('b1')).resolves.toBeNull();
  });
});
