import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { OrderPricingCalculator } from '../calculators/order-pricing.calculator.js';
import { OrderSearchRequestDto } from '../dto/order-search-request.dto.js';
import { OrderPersistenceService } from './order-persistence.service.js';

describe('OrderPersistenceService serial number search', () => {
  it.each(['1042', '№1042', '№ 1042'])(
    'searches sales by serial number %s',
    async (search) => {
      const order = {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      };
      const db = {
        order,
        $transaction: vi.fn((queries: Promise<unknown>[]) =>
          Promise.all(queries),
        ),
      };
      const service = new OrderPersistenceService(
        testDb(db),
        {} as OrderPricingCalculator,
      );

      await service.search('location-1', {
        page: 1,
        pageSize: 10,
        search,
      } as OrderSearchRequestDto);

      expect(order.findMany.mock.calls[0][0].where.OR).toContainEqual({
        number: 1042,
      });
    },
  );
});
