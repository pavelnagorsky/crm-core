import { AiFeature, AiNoticeKind } from '@prisma/client';
import { AiNoticesService } from './ai-notices.service.js';

const scope = { brandId: 'b', feature: AiFeature.TEAM_ASSISTANT };
const month = { limit: 1_000, period: '2026-12', renewsOn: '2027-01-01' };

function setup({ known = false } = {}) {
  const aiNotice = {
    createMany: vi.fn(async () => ({ count: known ? 0 : 1 })),
  };
  const publisher = { publish: vi.fn() };
  const service = new AiNoticesService(publisher as never);
  return { service, aiNotice, publisher, tx: { aiNotice } as never };
}

describe('AiNoticesService', () => {
  it('tells that the requests run out, by the period and the allowance', async () => {
    const { service, aiNotice, publisher, tx } = setup();
    await service.requestsUsed(scope, { ...month, used: 799 }, tx);
    expect(aiNotice.createMany).not.toHaveBeenCalled();
    await service.requestsUsed(scope, { ...month, used: 800 }, tx);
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
    expect(publisher.publish.mock.calls[0][2]).toMatchObject({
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
    await service.requestsUsed(scope, { ...month, used: 1_000 }, tx);
    expect(publisher.publish).not.toHaveBeenCalled();
  });
});
