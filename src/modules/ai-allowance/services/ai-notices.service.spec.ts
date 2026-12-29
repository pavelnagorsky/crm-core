import { AiFeature, AiNoticeKind } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { AiNoticesService } from './ai-notices.service.js';

const scope = { brandId: 'b', feature: AiFeature.TEAM_ASSISTANT };
const month = { limit: 1_000, period: '2026-12', renewsOn: '2027-01-01' };

function setup({ known = false } = {}) {
  const aiNotice = {
    createMany: vi.fn(async () => ({ count: known ? 0 : 1 })),
  };
  const publisher = { publish: vi.fn() };
  const service = new AiNoticesService(publisher as never, testDb());
  return { service, aiNotice, publisher, tx: { aiNotice } as never };
}

describe('AiNoticesService', () => {
  it('tells that the requests run out, by the period and the allowance', async () => {
    const { service, aiNotice, publisher, tx } = setup();
    await inTransaction(tx, () =>
      service.requestsUsed(scope, { ...month, used: 799 }),
    );
    expect(aiNotice.createMany).not.toHaveBeenCalled();
    await inTransaction(tx, () =>
      service.requestsUsed(scope, { ...month, used: 800 }),
    );
    expect(aiNotice.createMany).toHaveBeenCalledWith({
      data: [
        {
          ...scope,
          kind: AiNoticeKind.REQUESTS_LOW,
          subject: '2026-12:1000',
        },
      ],
      skipDuplicates: true,
    });
    expect(publisher.publish.mock.calls[0][1]).toMatchObject({
      brandId: 'b',
      data: {
        feature: scope.feature,
        kind: AiNoticeKind.REQUESTS_LOW,
        requests: { used: 800, limit: 1_000, renewsOn: '2027-01-01' },
      },
    });
  });

  it('says nothing twice', async () => {
    const { service, publisher, tx } = setup({ known: true });
    await inTransaction(tx, () =>
      service.requestsUsed(scope, { ...month, used: 1_000 }),
    );
    expect(publisher.publish).not.toHaveBeenCalled();
  });
});
